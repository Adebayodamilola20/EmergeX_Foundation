/** What the local agent can do. Everything stays inside the project folder. */

import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
	ALWAYS_BLOCKED_COMMANDS,
	getPermissionManager,
	parseCommand,
} from "../../../../packages/permissions/index.js";

export interface Outcome {
	ok: boolean;
	/** What the model is told. */
	output: string;
	summary?: string;
	/** Shown to the user under the row. */
	detail?: string;
}

/** A checked call, ready to run. */
export interface Prepared {
	/** Arguments in the form the UI draws. */
	display: Record<string, unknown>;
	/** Present when the user has to agree. The value says what "always" covers. */
	approvalKey?: string;
	run(signal: AbortSignal): Promise<Outcome>;
}

type Args = Record<string, unknown>;

interface Tool {
	description: string;
	parameters: Record<string, { type: string; description: string }>;
	required: string[];
	prepare(args: Args, root: string): Prepared;
}

/** A problem to report back to the model so it can correct itself. */
export class ToolError extends Error {}

const MAX_READ_LINES = 200;
const MAX_OUTPUT = 5000;
const COMMAND_TIMEOUT_MS = 120_000;
const SKIP = new Set(["node_modules", ".git", "dist", ".next", "build"]);

function text(args: Args, key: string, fallback?: string): string {
	const value = args[key] ?? fallback;
	if (typeof value !== "string") throw new ToolError(`"${key}" is missing.`);
	return value;
}

/** Resolve a path, following links, and refuse anything outside the project. */
export function resolveInside(root: string, given: string): string {
	const base = fs.realpathSync(root);
	const target = path.resolve(base, given);
	let existing = target;
	const missing: string[] = [];
	while (true) {
		try {
			existing = fs.realpathSync(existing);
			break;
		} catch {
			// A dangling link would let a new file land somewhere else.
			if (fs.lstatSync(existing, { throwIfNoEntry: false })) {
				throw new ToolError(`${given} is a broken link.`);
			}
			missing.unshift(path.basename(existing));
			existing = path.dirname(existing);
		}
	}
	const real = path.join(existing, ...missing);
	if (real !== base && !real.startsWith(base + path.sep)) {
		throw new ToolError(`${given} is outside the project folder.`);
	}
	return real;
}

function readText(file: string, given: string): string {
	const stat = fs.statSync(file, { throwIfNoEntry: false });
	if (!stat) throw new ToolError(`${given} doesn't exist.`);
	if (stat.isDirectory()) {
		throw new ToolError(`${given} is a folder. Use list_files.`);
	}
	const data = fs.readFileSync(file);
	if (data.subarray(0, 8000).includes(0)) {
		throw new ToolError(`${given} isn't a text file.`);
	}
	return data.toString("utf8");
}

const LOADERS: Record<string, "ts" | "tsx" | "js" | "jsx"> = {
	".ts": "ts",
	".mts": "ts",
	".tsx": "tsx",
	".js": "js",
	".mjs": "js",
	".jsx": "jsx",
};

function syntaxError(file: string, content: string): string | undefined {
	const ext = path.extname(file);
	try {
		if (ext === ".json") JSON.parse(content);
		else if (LOADERS[ext]) {
			new Bun.Transpiler({ loader: LOADERS[ext] }).transformSync(content);
		}
	} catch (err) {
		const first = err instanceof AggregateError ? err.errors[0] : err;
		return first instanceof Error
			? first.message
			: String(first?.message ?? first);
	}
	return undefined;
}

/** Small models sometimes repeat or drop a bracket. Catch it before it lands. */
function refuseBreaking(given: string, before: string, after: string) {
	const problem = syntaxError(given, after);
	if (problem && !syntaxError(given, before)) {
		throw new ToolError(
			`That would leave ${given} with a syntax error (${problem}), so nothing was changed. Check for repeated or missing lines.`,
		);
	}
}

/** The changed part of a file, so the model can see what it did. */
function around(content: string, at: number, length: number): string {
	const first = content.slice(0, at).split("\n").length - 1;
	const last = content.slice(0, at + length).split("\n").length;
	const lines = content.split("\n").slice(Math.max(0, first - 3), last + 3);
	return clip(lines.join("\n"), 1500);
}

/** Keep both ends: errors tend to be last, and context first. */
export function clip(s: string, max = MAX_OUTPUT): string {
	if (s.length <= max) return s;
	const head = Math.floor(max * 0.3);
	const tail = max - head;
	return `${s.slice(0, head)}\n[${s.length - max} characters left out]\n${s.slice(-tail)}`;
}

function capture(
	file: string,
	args: string[],
	cwd: string,
): Promise<{ code: number; out: string }> {
	return new Promise((resolve) => {
		execFile(
			file,
			args,
			{ cwd, maxBuffer: 20_000_000, timeout: 20_000 },
			(err, stdout) =>
				resolve({
					code: err ? (typeof err.code === "number" ? err.code : 127) : 0,
					out: stdout,
				}),
		);
	});
}

function walk(dir: string, root: string, found: string[] = []): string[] {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (found.length >= 5000) break;
		if (SKIP.has(entry.name)) continue;
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) walk(full, root, found);
		else found.push(path.relative(root, full));
	}
	return found;
}

function blockedReason(command: string): string | undefined {
	for (const part of command.split(/&&|\|\||[;|&\n]/)) {
		const parsed = parseCommand(part.trim());
		const name = path.basename(parsed.command);
		const rule = ALWAYS_BLOCKED_COMMANDS.find(
			(r) =>
				r.command === name &&
				r.args.every((a) => parsed.args.some((given) => given === a)),
		);
		if (rule) return rule.description;
	}
	if (getPermissionManager().checkPermission(command) === "denied") {
		return "your permission settings deny it";
	}
	return undefined;
}

const running = new Set<number>();

function killGroup(pid: number | undefined) {
	try {
		if (pid) process.kill(-pid, "SIGKILL");
	} catch {
		// Already gone.
	}
}

/** Commands run in their own group, so closing emergex has to end them too. */
export function stopAllCommands(): void {
	for (const pid of running) killGroup(pid);
}

function runShell(
	command: string,
	cwd: string,
	signal: AbortSignal,
): Promise<Outcome> {
	return new Promise((resolve, reject) => {
		// Its own process group, so stopping also stops anything it started.
		const child = spawn("sh", ["-c", command], {
			cwd,
			detached: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		let timedOut = false;
		const collect = (data: Buffer) => {
			output += data.toString();
			if (output.length > 400_000) output = output.slice(-200_000);
		};
		child.stdout.on("data", collect);
		child.stderr.on("data", collect);
		if (child.pid) running.add(child.pid);
		const kill = () => killGroup(child.pid);
		const onAbort = () => {
			kill();
			reject(signal.reason);
		};
		signal.addEventListener("abort", onAbort, { once: true });
		const timer = setTimeout(() => {
			timedOut = true;
			kill();
		}, COMMAND_TIMEOUT_MS);
		const done = () => {
			if (child.pid) running.delete(child.pid);
			clearTimeout(timer);
			signal.removeEventListener("abort", onAbort);
		};
		child.on("error", (err) => {
			done();
			resolve({ ok: false, output: err.message, summary: "didn't start" });
		});
		child.on("close", (code) => {
			done();
			// biome-ignore lint/suspicious/noControlCharactersInRegex: colour codes
			const clean = output.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trim();
			const ok = code === 0 && !timedOut;
			const summary = timedOut ? "stopped after 2 minutes" : `exit ${code}`;
			resolve({
				ok,
				output: `${summary}\n${clip(clean)}`,
				summary: ok ? undefined : summary,
				detail:
					clean
						.split("\n")
						.slice(ok ? -4 : -10)
						.join("\n") || undefined,
			});
		});
	});
}

const PATH = { type: "string", description: "Path inside the project" };

export const TOOLS: Record<string, Tool> = {
	list_files: {
		description: "List the project's files",
		parameters: { path: { type: "string", description: "Folder, default ." } },
		required: [],
		prepare(args, root) {
			const given = text(args, "path", ".") || ".";
			const dir = resolveInside(root, given);
			return {
				display: { path: given },
				async run() {
					if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
						throw new ToolError(`${given} isn't a folder.`);
					}
					const git = await capture(
						"git",
						["ls-files", "--cached", "--others", "--exclude-standard"],
						dir,
					);
					const files =
						git.code === 0
							? git.out.split("\n").filter(Boolean)
							: walk(dir, dir).sort();
					const shown = files.slice(0, 150).join("\n");
					const more =
						files.length > 150 ? `\n[${files.length - 150} more]` : "";
					return {
						ok: true,
						output: clip(shown + more) || "No files.",
						summary: `${files.length} files`,
					};
				},
			};
		},
	},
	search: {
		description: "Find lines that contain some text, in all project files",
		parameters: {
			query: { type: "string", description: "Exact text to find" },
		},
		required: ["query"],
		prepare(args, root) {
			const query = text(args, "query");
			if (!query) throw new ToolError('"query" is empty.');
			return {
				display: { query },
				async run() {
					const flags = ["-n", "-I", "-F"];
					let found = await capture(
						"git",
						["grep", "--untracked", ...flags, "-e", query],
						root,
					);
					if (found.code > 1) {
						const skip = [...SKIP].map((d) => `--exclude-dir=${d}`);
						found = await capture(
							"grep",
							["-r", ...flags, ...skip, "-e", query, "."],
							root,
						);
					}
					const lines = found.out.split("\n").filter(Boolean);
					return {
						ok: true,
						output:
							clip(
								lines
									.slice(0, 50)
									.map((l) => l.slice(0, 200))
									.join("\n"),
							) || "No matches.",
						summary: `${lines.length} matches`,
					};
				},
			};
		},
	},
	read_file: {
		description: `Read a text file, up to ${MAX_READ_LINES} lines at a time`,
		parameters: {
			path: PATH,
			start_line: { type: "integer", description: "First line, default 1" },
		},
		required: ["path"],
		prepare(args, root) {
			const given = text(args, "path");
			const file = resolveInside(root, given);
			const start = Math.max(1, Math.floor(Number(args.start_line)) || 1);
			return {
				display: { path: given },
				async run() {
					const lines = readText(file, given).split("\n");
					const part = lines.slice(start - 1, start - 1 + MAX_READ_LINES);
					let body = part.join("\n");
					let last = start - 1 + part.length;
					if (body.length > MAX_OUTPUT) {
						const whole = body.slice(0, MAX_OUTPUT).split("\n").slice(0, -1);
						body = whole.length ? whole.join("\n") : body.slice(0, MAX_OUTPUT);
						last = start - 1 + Math.max(1, whole.length);
					}
					const note =
						last < lines.length
							? `\n[Lines ${start}-${last} of ${lines.length}. Continue with start_line ${last + 1}.]`
							: "";
					return {
						ok: true,
						output: body + note || "The file is empty.",
						summary: `${part.length} lines`,
					};
				},
			};
		},
	},
	edit_file: {
		description:
			"Replace one piece of text in a file. old_text must be copied exactly and appear once",
		parameters: {
			path: PATH,
			old_text: {
				type: "string",
				description: "Text to replace, copied exactly, appearing only once",
			},
			new_text: { type: "string", description: "Text to put there" },
		},
		required: ["path", "old_text", "new_text"],
		prepare(args, root) {
			const given = text(args, "path");
			const oldText = text(args, "old_text");
			const newText = text(args, "new_text");
			const file = resolveInside(root, given);
			const before = readText(file, given);
			if (!oldText) throw new ToolError('"old_text" is empty.');
			if (oldText === newText) {
				throw new ToolError("old_text and new_text are the same.");
			}
			const count = before.split(oldText).length - 1;
			if (count === 0) {
				throw new ToolError(
					`old_text isn't in ${given}. Read the file and copy the text exactly.`,
				);
			}
			if (count > 1) {
				throw new ToolError(
					`old_text appears ${count} times in ${given}. Include more lines around it.`,
				);
			}
			const at = before.indexOf(oldText);
			const after =
				before.slice(0, at) + newText + before.slice(at + oldText.length);
			refuseBreaking(given, before, after);
			return {
				display: { path: given, oldText, newText },
				approvalKey: "edits",
				async run() {
					if (readText(file, given) !== before) {
						throw new ToolError(`${given} changed meanwhile. Read it again.`);
					}
					fs.writeFileSync(file, after);
					const now = around(after, at, newText.length);
					return { ok: true, output: `Edited. That part now reads:\n${now}` };
				},
			};
		},
	},
	append_file: {
		description:
			"Add text at the end of an existing file, such as a new function",
		parameters: {
			path: PATH,
			text: { type: "string", description: "Only the new text" },
		},
		required: ["path", "text"],
		prepare(args, root) {
			const given = text(args, "path");
			const added = text(args, "text").replace(/^\n+|\n+$/g, "");
			const file = resolveInside(root, given);
			const before = readText(file, given);
			if (!added) throw new ToolError('"text" is empty.');
			const start = before.trimEnd();
			const after = `${start}${start ? "\n\n" : ""}${added}\n`;
			refuseBreaking(given, before, after);
			return {
				display: { path: given, newText: added },
				approvalKey: "edits",
				async run() {
					if (readText(file, given) !== before) {
						throw new ToolError(`${given} changed meanwhile. Read it again.`);
					}
					fs.writeFileSync(file, after);
					const now = around(
						after,
						after.length - added.length - 1,
						added.length,
					);
					return { ok: true, output: `Added. The end now reads:\n${now}` };
				},
			};
		},
	},
	write_file: {
		description: "Create a new file",
		parameters: {
			path: PATH,
			content: { type: "string", description: "The full contents" },
		},
		required: ["path", "content"],
		prepare(args, root) {
			const given = text(args, "path");
			const content = text(args, "content");
			const file = resolveInside(root, given);
			const stat = fs.statSync(file, { throwIfNoEntry: false });
			if (stat?.isDirectory()) throw new ToolError(`${given} is a folder.`);
			refuseBreaking(given, "", content);
			return {
				display: { path: given, content, replaces: Boolean(stat) },
				approvalKey: "edits",
				async run() {
					fs.mkdirSync(path.dirname(file), { recursive: true });
					fs.writeFileSync(file, content);
					return {
						ok: true,
						output: `Wrote ${given}.`,
						summary: stat ? "replaced" : "new file",
					};
				},
			};
		},
	},
	run_command: {
		description: "Run a shell command in the project folder",
		parameters: { command: { type: "string", description: "The command" } },
		required: ["command"],
		prepare(args, root) {
			const command = text(args, "command").trim();
			if (!command) throw new ToolError('"command" is empty.');
			const reason = blockedReason(command);
			if (reason) throw new ToolError(`That command is blocked: ${reason}.`);
			return {
				display: { command },
				approvalKey: `run:${command}`,
				run: (signal) => runShell(command, root, signal),
			};
		},
	},
};
