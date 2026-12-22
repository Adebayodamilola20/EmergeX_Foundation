#!/usr/bin/env bun
/**
 * emergex terminal UI entry point.
 *
 * Draws into the normal terminal buffer, so scrolling, selecting and copying
 * all work the way they do everywhere else.
 */

import * as os from "node:os";
import { render } from "ink";
import React from "react";
import pkg from "../../../package.json";
import { type ParsedTuiCli, parseTuiArgv } from "./lib/tui-cli.js";
import { Screen } from "./ui/Screen.js";
import { createPreviewEngine } from "./ui/preview-engine.js";

const BRACKETED_PASTE_ON = "\x1b[?2004h";
const BRACKETED_PASTE_OFF = "\x1b[?2004l";

/** Say so when someone passes an option that has no effect yet. */
function unusedOptions(cli: ParsedTuiCli): string[] {
	const used = [
		cli.model && "--model",
		cli.provider && "--provider",
		cli.sessionResume && "--resume",
		cli.sessionName && "--name",
		cli.yes && "--yes",
		cli.infiniteFlag && "--infinite",
	].filter(Boolean);
	if (used.length === 0) return [];
	return [`${used.join(", ")} won't do anything until a model is connected.`];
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
const engine = createPreviewEngine();

process.stdout.write(BRACKETED_PASTE_ON);
process.on("exit", () => process.stdout.write(BRACKETED_PASTE_OFF));

const app = render(
	<Screen
		engine={engine}
		header={{ version: pkg.version, directory }}
		notices={unusedOptions(parseTuiArgv(process.argv.slice(2)))}
	/>,
	{ exitOnCtrlC: false },
);

await app.waitUntilExit();
process.exit(0);
