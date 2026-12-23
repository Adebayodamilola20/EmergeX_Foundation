/**
 * A scripted stand-in for a model, for trying the UI with --preview.
 * It never reads, writes or runs anything.
 */

import type { Engine, EngineEvents, ToolCall } from "./engine.js";

const EDIT: ToolCall = {
	id: "edit",
	name: "edit_file",
	args: {
		path: "src/auth/login.ts",
		oldText: "  return res.status(403).end();",
		newText: "  return res.status(401).end();",
	},
};

const LONG_REPLY = `This is sample text, so you can see how a longer answer reads.

## Headings and lists

- Text wraps to the window and stops at a comfortable width, so a wide terminal doesn't give you one very long line to follow.
- **Bold** marks what matters, and \`code\` stands out from the words around it.

\`\`\`ts
export function add(a: number, b: number) {
  return a + b;
}
\`\`\`

You can scroll back and copy any of this with your terminal as usual.`;

function pause(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(signal.reason);
		const onAbort = () => {
			clearTimeout(timer);
			reject(signal.reason);
		};
		const timer = setTimeout(() => {
			signal.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		signal.addEventListener("abort", onAbort, { once: true });
	});
}

export function createPreviewEngine(speed = 1): Engine {
	let turn = 0;
	let alwaysEdit = false;

	async function editTurn(ev: EngineEvents, signal: AbortSignal) {
		const wait = (ms: number) => pause(ms * speed, signal);
		await wait(700);
		ev.onText(
			"This is a sample turn. No model is connected, so nothing on your disk is read or changed.\n\nThe test expects a 401 but the handler returns 403. I'll fix the handler.",
		);
		ev.onToolStart({
			id: "read",
			name: "read_file",
			args: { path: "src/auth/login.ts" },
		});
		await wait(600);
		ev.onToolEnd({ id: "read", ok: true, summary: "48 lines" });

		if (!alwaysEdit) {
			const answer = await ev.askApproval(EDIT);
			if (answer === "no") {
				ev.onToolDenied(EDIT);
				ev.onText("Okay, I left the file alone. What would you like instead?");
				return;
			}
			alwaysEdit = answer === "always";
		}
		ev.onToolStart(EDIT);
		await wait(500);
		ev.onToolEnd({ id: "edit", ok: true });

		ev.onToolStart({
			id: "run",
			name: "run_command",
			args: { command: "bun test login" },
		});
		await wait(1800);
		ev.onToolEnd({ id: "run", ok: true, summary: "sample result" });
		await wait(400);
		ev.onText("Wrong passwords now return 401. That's the end of the sample.");
	}

	async function longTurn(ev: EngineEvents, signal: AbortSignal) {
		await pause(900 * speed, signal);
		ev.onText(LONG_REPLY);
	}

	async function failingTurn(ev: EngineEvents, signal: AbortSignal) {
		await pause(500 * speed, signal);
		ev.onToolStart({
			id: "fail",
			name: "run_command",
			args: { command: "bun run build" },
		});
		await pause(1200 * speed, signal);
		ev.onToolEnd({
			id: "fail",
			ok: false,
			summary: "exit 1",
			detail: 'src/index.ts:3:21\nerror: Could not resolve "./missing"',
		});
		await pause(500 * speed, signal);
		ev.onText(
			"The sample build failed: `src/index.ts` imports `./missing`, which doesn't exist. This is how a failure looks.",
		);
	}

	const turns = [editTurn, longTurn, failingTurn];

	return {
		label: "preview, no model connected",
		subscribe: () => () => {},
		async send(_text, events, signal) {
			await turns[turn++ % turns.length](events, signal);
		},
		reset() {
			turn = 0;
			alwaysEdit = false;
		},
	};
}
