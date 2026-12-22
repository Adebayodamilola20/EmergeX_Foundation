/** Conversation state. Finished items are append-only; everything else is live. */

import type { ToolCall, ToolResult } from "./engine.js";

export type ToolStatus = "ok" | "failed" | "stopped" | "denied";

export type NewItem =
	| { kind: "header" }
	| { kind: "user"; text: string }
	| { kind: "assistant"; text: string }
	| {
			kind: "tool";
			call: ToolCall;
			status: ToolStatus;
			summary?: string;
			detail?: string;
	  }
	| { kind: "notice"; text: string }
	| { kind: "error"; text: string };

export type Item = NewItem & { key: string };

export interface State {
	/** Changes on clear, so the finished list is drawn again from the top. */
	epoch: number;
	items: Item[];
	running: ToolCall[];
	/** The part of the reply being written now. */
	writing: string;
	startedAt: number | null;
}

export type Action =
	| { type: "add"; item: NewItem }
	| { type: "send"; text: string; at: number }
	| { type: "progress"; text: string }
	| { type: "said"; text: string }
	| { type: "tool-start"; call: ToolCall }
	| { type: "tool-end"; result: ToolResult }
	| { type: "finish" }
	| { type: "stop" }
	| { type: "clear" };

function add(state: State, ...items: NewItem[]): State {
	const keyed = items.map((item, i) => ({
		...item,
		key: `${state.epoch}-${state.items.length + i}`,
	}));
	return { ...state, items: [...state.items, ...keyed] };
}

function fresh(epoch: number): State {
	return add(
		{ epoch, items: [], running: [], writing: "", startedAt: null },
		{ kind: "header" },
	);
}

export function initialState(notices: string[] = []): State {
	return add(
		fresh(0),
		...notices.map((text) => ({ kind: "notice" as const, text })),
	);
}

export function reduce(state: State, action: Action): State {
	switch (action.type) {
		case "add":
			return add(state, action.item);
		case "send":
			return {
				...add(state, { kind: "user", text: action.text }),
				startedAt: action.at,
			};
		case "progress":
			return { ...state, writing: action.text };
		case "said":
			return add(
				{ ...state, writing: "" },
				{ kind: "assistant", text: action.text },
			);
		case "tool-start":
			return { ...state, running: [...state.running, action.call] };
		case "tool-end": {
			const { id, ok, summary, detail } = action.result;
			const call = state.running.find((c) => c.id === id);
			if (!call) return state;
			return add(
				{ ...state, running: state.running.filter((c) => c !== call) },
				{ kind: "tool", call, status: ok ? "ok" : "failed", summary, detail },
			);
		}
		case "finish":
			return { ...state, running: [], writing: "", startedAt: null };
		case "stop":
			return add(
				{ ...state, running: [], writing: "", startedAt: null },
				...(state.writing
					? [{ kind: "assistant" as const, text: state.writing }]
					: []),
				...state.running.map((call) => ({
					kind: "tool" as const,
					call,
					status: "stopped" as const,
				})),
				{ kind: "notice", text: "Stopped." },
			);
		case "clear":
			return fresh(state.epoch + 1);
	}
}
