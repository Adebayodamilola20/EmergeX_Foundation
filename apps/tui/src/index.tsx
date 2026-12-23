#!/usr/bin/env bun
/**
 * emergex terminal UI entry point.
 *
 * Draws into the normal terminal buffer, so scrolling, selecting and copying
 * all work the way they do everywhere else.
 */

import { execFileSync } from "node:child_process";
import * as os from "node:os";
import { render } from "ink";
import React from "react";
import pkg from "../../../package.json";
import { type ParsedTuiCli, parseTuiArgv } from "./lib/tui-cli.js";
import { createLocalEngine } from "./local/engine.js";
import { saveModel, savedModel } from "./local/settings.js";
import { stopAllCommands } from "./local/tools.js";
import { Screen } from "./ui/Screen.js";
import { Splash } from "./ui/components/Splash.js";
import { createPreviewEngine } from "./ui/preview-engine.js";

const ALT_SCREEN_ON = "\x1b[?1049h\x1b[H";
const ALT_SCREEN_OFF = "\x1b[?1049l";
const BRACKETED_PASTE_ON = "\x1b[?2004h";
const BRACKETED_PASTE_OFF = "\x1b[?2004l";

/** Say so when someone passes an option that has no effect yet. */
function unusedOptions(cli: ParsedTuiCli): string[] {
	const used = [
		cli.provider && cli.provider !== "ollama" && "--provider",
		cli.sessionResume && "--resume",
		cli.sessionName && "--name",
		cli.yes && "--yes",
		cli.infiniteFlag && "--infinite",
	].filter(Boolean);
	if (used.length === 0) return [];
	return [
		`${used.join(", ")} doesn't work in the new interface yet, so it was ignored.`,
	];
}

if (!process.stdin.isTTY || !process.stdout.isTTY) {
	console.error("emergex needs an interactive terminal.");
	process.exit(1);
}

const home = os.homedir();
const cwd = process.cwd();
const directory =
	cwd === home || cwd.startsWith(`${home}/`)
		? `~${cwd.slice(home.length)}`
		: cwd;
const argv = process.argv.slice(2);
const cli = parseTuiArgv(argv);
const local = argv.includes("--preview")
	? null
	: createLocalEngine({
			directory: cwd,
			model: cli.model ?? savedModel(),
			onModelChosen: saveModel,
		});
const engine = local ?? createPreviewEngine();
// Loading the model takes a while, so begin while the opening screen is up.
const startup = local?.start();
startup?.catch(() => {}); // The screen reports it once it's there to do so.

process.on("exit", stopAllCommands);
for (const signal of ["SIGHUP", "SIGTERM"] as const) {
	process.on(signal, () => process.exit(1));
}

function currentBranch(): string | undefined {
	try {
		const out = execFileSync("git", ["branch", "--show-current"], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 1000,
		});
		return out.trim() || undefined;
	} catch {
		return undefined; // Not a git repository.
	}
}

/** Shown on the alternate screen, so it leaves nothing behind in scrollback. */
async function showSplash(): Promise<void> {
	let quit = false;
	const leave = () => process.stdout.write(ALT_SCREEN_OFF);
	process.on("exit", leave);
	process.stdout.write(ALT_SCREEN_ON);
	const splash = render(
		<Splash
			onQuit={() => {
				quit = true;
			}}
		/>,
		{ exitOnCtrlC: false },
	);
	await splash.waitUntilExit();
	process.off("exit", leave);
	leave();
	if (quit) process.exit(0);
}

await showSplash();

process.stdout.write(BRACKETED_PASTE_ON);
process.on("exit", () => process.stdout.write(BRACKETED_PASTE_OFF));

const app = render(
	<Screen
		engine={engine}
		header={{ version: pkg.version, directory, branch: currentBranch() }}
		startup={startup}
		notices={unusedOptions(cli)}
	/>,
	{ exitOnCtrlC: false },
);

await app.waitUntilExit();
process.exit(0);
