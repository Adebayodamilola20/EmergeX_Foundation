import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ApprovalAnswer, ToolResult } from "../../ui/engine";
import { createLocalEngine, trim } from "../engine";
import type { ChatMessage } from "../ollama";
import { parseStep, partialAnswer } from "../step";
import { TOOLS } from "../tools";

const call = (name: string, args: object) =>
	JSON.stringify({ name, arguments: args }, null, 2);
const answer = (text: string) => call("answer", { text });

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "emergex-test-"));
	fs.writeFileSync(path.join(root, "a.txt"), "one\ntwo\ntwo\n");
});
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");

describe("steps", () => {
	test("an answer can be shown while it arrives", () => {
		const text = 'Line one.\n"Quoted" \u00e9 \\ end';
		const raw = answer(text);
		for (let i = 0; i <= raw.length; i++) {
			expect(text.startsWith(partialAnswer(raw.slice(0, i)))).toBe(true);
		}
		expect(partialAnswer(raw)).toBe(text);
	});

	test("a tool step shows nothing, and unknown steps are refused", () => {
		expect(partialAnswer(call("read_file", { path: "a" }))).toBe("");
		expect(parseStep(call("read_file", { path: "a" }))?.args.path).toBe("a");
		expect(parseStep(call("format_disk", {}))).toBeUndefined();
		expect(parseStep('{"name": "answer", "argum')).toBeUndefined();
	});
});

describe("tools", () => {
	const signal = new AbortController().signal;

	test("an edit is literal, even with replacement patterns", async () => {
		const args = { path: "a.txt", old_text: "one", new_text: "$& $1 $$" };
		await TOOLS.edit_file.prepare(args, root).run(signal);
		expect(read("a.txt")).toBe("$& $1 $$\ntwo\ntwo\n");
	});

	test("an unclear or missing edit is refused before asking", () => {
		const edit = (old_text: string) => () =>
			TOOLS.edit_file.prepare({ path: "a.txt", old_text, new_text: "x" }, root);
		expect(edit("two")).toThrow("2 times");
		expect(edit("nope")).toThrow("isn't in a.txt");
	});

	test("a change that would break the syntax is refused, others aren't", async () => {
		fs.writeFileSync(
			path.join(root, "f.ts"),
			"export const a = () => {\n\treturn 1;\n};\n",
		);
		const edit = (old_text: string, new_text: string) =>
			TOOLS.edit_file.prepare({ path: "f.ts", old_text, new_text }, root);
		expect(() => edit("return 1;", "return 1;\n}")).toThrow("syntax error");
		const done = await edit("return 1;", "return 2;").run(signal);
		expect(done.output).toContain("return 2;");
		await TOOLS.append_file
			.prepare({ path: "f.ts", text: "export const b = 3;" }, root)
			.run(signal);
		expect(read("f.ts")).toEndWith("};\n\nexport const b = 3;\n");
	});

	test("a file changed while waiting for an answer isn't overwritten", async () => {
		const args = { path: "a.txt", old_text: "one", new_text: "1" };
		const prepared = TOOLS.edit_file.prepare(args, root);
		fs.writeFileSync(path.join(root, "a.txt"), "one, changed\n");
		await expect(prepared.run(signal)).rejects.toThrow("changed meanwhile");
	});

	test("paths outside the project are refused, also through links", () => {
		fs.symlinkSync(os.homedir(), path.join(root, "home"));
		fs.symlinkSync("/nowhere/x", path.join(root, "dangling"));
		const write = (p: string) => () =>
			TOOLS.write_file.prepare({ path: p, content: "" }, root);
		expect(write("../x")).toThrow("outside");
		expect(write("/etc/x")).toThrow("outside");
		expect(write("home/x")).toThrow("outside");
		expect(write("dangling")).toThrow("broken link");
	});

	test("every change and command needs approval; reading doesn't", () => {
		const key = (name: string, args: object) =>
			TOOLS[name].prepare(args as Record<string, unknown>, root).approvalKey;
		expect(key("write_file", { path: "b", content: "" })).toBe("edits");
		expect(key("run_command", { command: "git push" })).toBe("run:git push");
		expect(key("read_file", { path: "a.txt" })).toBeUndefined();
	});

	test("destructive commands are blocked outright", () => {
		const run = (command: string) => () =>
			TOOLS.run_command.prepare({ command }, root);
		expect(run("rm -rf /")).toThrow("blocked");
		expect(run("ls && rm -rf /")).toThrow("blocked");
		expect(run("rm -rf /tmp/some-folder")).not.toThrow();
	});

	test("a failing command is a failure, and stopping kills it", async () => {
		const failed = await TOOLS.run_command
			.prepare({ command: "echo bad; exit 3" }, root)
			.run(signal);
		expect(failed).toMatchObject({
			ok: false,
			summary: "exit 3",
			detail: "bad",
		});

		const stop = new AbortController();
		const slow = TOOLS.run_command
			.prepare({ command: "(sleep 1; touch late) & wait" }, root)
			.run(stop.signal);
		setTimeout(() => stop.abort(new Error("Stopped")), 100);
		await expect(slow).rejects.toThrow("Stopped");
		await Bun.sleep(1200);
		expect(fs.existsSync(path.join(root, "late"))).toBe(false);
	});
});

test("trimming drops whole old turns", () => {
	const turn = (n: number): ChatMessage[] => [
		{ role: "user", content: `q${n}` },
		{ role: "assistant", content: "x".repeat(900) },
	];
	const history = [...turn(1), ...turn(2), ...turn(3)];
	expect(trim(history, [{ role: "user", content: "now" }], 700)).toBe(true);
	expect(history[0]?.role).toBe("user");
	expect(history).toHaveLength(2);
});

describe("conversation", () => {
	let replies: string[];
	let requests: ChatMessage[][];
	let doneReason = "stop";
	const server = Bun.serve({
		port: 0,
		async fetch(req) {
			if (req.url.endsWith("/api/tags")) {
				const model = (
					name: string,
					modified_at: string,
					capabilities: string[],
				) => ({ name, modified_at, capabilities });
				return Response.json({
					models: [
						model("old:latest", "2026-01-01T00:00:00Z", ["completion"]),
						model("embed:latest", "2026-12-01T00:00:00Z", ["embedding"]),
						model("mine:latest", "2026-06-01T00:00:00Z", ["completion"]),
					],
				});
			}
			const body = (await req.json()) as { messages: ChatMessage[] };
			requests.push(body.messages);
			const text = replies.shift() ?? answer("Done.");
			return new Response(
				new ReadableStream({
					async start(c) {
						const send = (o: object) =>
							c.enqueue(new TextEncoder().encode(`${JSON.stringify(o)}\n`));
						try {
							for (const part of text.match(/[\s\S]{1,7}/g) ?? []) {
								send({ message: { content: part }, done: false });
								await Bun.sleep(1);
							}
							if (text === "HANG") await Bun.sleep(3000);
							send({
								message: { content: "" },
								done: true,
								done_reason: doneReason,
							});
							c.close();
						} catch {}
					},
				}),
			);
		},
	});
	afterAll(() => {
		server.stop(true);
	});
	beforeEach(() => {
		replies = [];
		requests = [];
		doneReason = "stop";
	});

	function setup(answers: ApprovalAnswer[] = []) {
		const engine = createLocalEngine({
			directory: root,
			baseUrl: `http://localhost:${server.port}`,
		});
		const log: string[] = [];
		const ends: ToolResult[] = [];
		let asked = 0;
		const send = (text: string, signal = new AbortController().signal) =>
			engine.send(
				text,
				{
					onText: (t) => log.push(`said ${t}`),
					onTextProgress() {},
					onNotice: (t) => log.push(`notice ${t}`),
					onToolStart: (c) => log.push(`start ${c.name}`),
					onToolEnd: (r) => ends.push(r),
					onToolDenied: (c) => log.push(`denied ${c.name}`),
					askApproval: async () => {
						asked++;
						return answers.shift() ?? "no";
					},
				},
				signal,
			);
		return { engine, send, log, ends, asked: () => asked };
	}

	test("picks the newest chat model, reads, then answers with the result", async () => {
		replies = [call("read_file", { path: "a.txt" }), answer("Three lines.")];
		const t = setup();
		await t.send("what's in a.txt?");
		expect(t.engine.label).toBe("mine:latest");
		expect(t.log).toEqual(["start read_file", "said Three lines."]);
		expect(requests[1].at(-1)).toMatchObject({
			role: "tool",
			content: "one\ntwo\ntwo\n",
		});
		expect(requests[1].at(-2)?.role).toBe("assistant");
	});

	test("saying no leaves the file alone and ends the turn", async () => {
		replies = [
			call("edit_file", { path: "a.txt", old_text: "one", new_text: "1" }),
		];
		const t = setup(["no"]);
		await t.send("edit it");
		expect(read("a.txt")).toStartWith("one");
		expect(t.log).toEqual(["denied edit_file"]);
		await t.send("ok");
		expect(requests[1].some((m) => m.content.includes("said no"))).toBe(true);
	});

	test("allowing all edits covers edits but not commands", async () => {
		const edit = (a: string, b: string) =>
			call("edit_file", { path: "a.txt", old_text: a, new_text: b });
		replies = [
			edit("one", "1"),
			edit("1", "uno"),
			call("run_command", { command: "true" }),
		];
		const t = setup(["always", "no"]);
		await t.send("go");
		expect(read("a.txt")).toStartWith("uno");
		expect(t.asked()).toBe(2);
		expect(t.log.at(-1)).toBe("denied run_command");
	});

	test("a bad edit is reported to the model without asking the user", async () => {
		replies = [
			call("edit_file", { path: "a.txt", old_text: "zzz", new_text: "1" }),
		];
		const t = setup();
		await t.send("edit it");
		expect(t.asked()).toBe(0);
		expect(t.ends[0].ok).toBe(false);
		expect(requests[1].at(-1)?.content).toStartWith("Error: old_text isn't in");
	});

	test("doesn't let the model quit while its last command fails", async () => {
		const run = (command: string) => call("run_command", { command });
		replies = [
			run("false"),
			answer("I'll fix it."),
			run("true"),
			answer("Fixed."),
		];
		const t = setup(["yes", "yes"]);
		await t.send("go");
		expect(t.ends.map((e) => e.ok)).toEqual([false, true]);
		expect(t.log.at(-1)).toBe("said Fixed.");
		expect(requests).toHaveLength(4);
	});

	test("stops a model that repeats itself", async () => {
		replies = Array(10).fill(call("read_file", { path: "a.txt" }));
		const t = setup();
		await t.send("loop");
		expect(requests).toHaveLength(3);
		expect(t.log.at(-1)).toContain("repeating");
	});

	test("running the same command again after each edit isn't repeating", async () => {
		const run = call("run_command", { command: "true" });
		const edit = (a: string, b: string) =>
			call("edit_file", { path: "a.txt", old_text: a, new_text: b });
		replies = [
			run,
			run,
			edit("one", "1"),
			run,
			edit("1", "uno"),
			run,
			answer("Done."),
		];
		const t = setup(["always", "always"]);
		await t.send("go");
		expect(t.log.at(-1)).toBe("said Done.");
	});

	test("a call cut off by the length limit doesn't run", async () => {
		doneReason = "length";
		replies = [
			'{"name": "write_file", "arguments": {"path": "b", "content": "abc',
		];
		const t = setup(["yes"]);
		await t.send("write");
		expect(fs.existsSync(path.join(root, "b"))).toBe(false);
		expect(t.log).toHaveLength(1);
		expect(t.log[0]).toContain("cut off");
	});

	test("stopping ends the turn and the next one still works", async () => {
		replies = ["HANG", answer("Fine.")];
		const t = setup();
		const stop = new AbortController();
		setTimeout(() => stop.abort(new Error("Stopped")), 80);
		await expect(t.send("slow", stop.signal)).rejects.toThrow();
		await t.send("again");
		expect(t.log.at(-1)).toBe("said Fine.");
		expect(requests[1].map((m) => m.role)).toEqual([
			"system",
			"user",
			"assistant",
			"user",
		]);
	});

	test("explains when Ollama isn't running", async () => {
		const engine = createLocalEngine({
			directory: root,
			baseUrl: "http://127.0.0.1:9",
		});
		await expect(engine.start()).rejects.toThrow("Can't reach Ollama");
		expect(engine.label).toBe("Ollama isn't responding");
	});
});
