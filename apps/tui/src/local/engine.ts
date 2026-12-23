/** Runs conversations against a model on this computer, through Ollama. */

import type { Engine, EngineEvents, ToolCall } from "../ui/engine.js";
import {
	CONTEXT_TOKENS,
	type ChatMessage,
	listModels,
	ollamaUrl,
	streamChat,
} from "./ollama.js";
import { systemPrompt } from "./prompt.js";
import { STEP_FORMAT, type Step, parseStep, partialAnswer } from "./step.js";
import { type Outcome, type Prepared, TOOLS } from "./tools.js";

const MAX_STEPS = 25;
const MAX_PUSHES = 2;
const CHANGES = new Set(["edit_file", "append_file", "write_file"]);
const STILL_FAILING =
	"The last command failed and hasn't passed since. If you can fix it, take the next step now. If you can't, answer with what is still broken.";
const CLOSED = JSON.stringify({
	name: "answer",
	arguments: { text: "Okay, I stopped there and left that request." },
});
const MAX_REPLY_TOKENS = 2048;
const MAX_REPEATS = 3;
/** Rough, and on the cautious side for code. */
const CHARS_PER_TOKEN = 3;

function size(messages: ChatMessage[]): number {
	const chars = messages.reduce((n, m) => n + m.content.length + 20, 0);
	return Math.ceil(chars / CHARS_PER_TOKEN);
}

/**
 * Make room for the next reply. Whole turns go first, and well past the limit,
 * because every trim makes the model read the conversation again from the start.
 */
export function trim(
	history: ChatMessage[],
	turn: ChatMessage[],
	budget: number,
): boolean {
	if (size(history) + size(turn) <= budget) return false;
	const target = budget / 2;
	while (history.length > 0 && size(history) + size(turn) > target) {
		const next = history.findIndex((m, i) => i > 0 && m.role === "user");
		history.splice(0, next === -1 ? history.length : next);
	}
	const results = turn.filter((m) => m.role === "tool").slice(0, -1);
	for (const m of results) {
		if (size(turn) <= target) break;
		if (m.content.length > 200) m.content = "[Older output removed for space.]";
	}
	return true;
}

export interface LocalOptions {
	directory: string;
	model?: string;
	baseUrl?: string;
	onModelChosen?(model: string): void;
}

export interface LocalEngine extends Engine {
	/** Find a model and get it ready, so the first reply starts sooner. */
	start(): Promise<void>;
}

export function createLocalEngine(options: LocalOptions): LocalEngine {
	const base = options.baseUrl ?? ollamaUrl();
	const system: ChatMessage = {
		role: "system",
		content: systemPrompt(options.directory),
	};
	const budget = CONTEXT_TOKENS - MAX_REPLY_TOKENS - size([system]);

	let model = "";
	let label = "looking for a model";
	let history: ChatMessage[] = [];
	let nextId = 0;
	let warming: AbortController | null = null;
	const always = new Set<string>();
	const listeners = new Set<() => void>();

	function setLabel(text: string) {
		label = text;
		for (const l of listeners) l();
	}

	async function pickModel(): Promise<void> {
		if (model) return;
		const models = await listModels(base);
		const want = options.model;
		const found = want
			? models.find((m) => m === want || m === `${want}:latest`)
			: models[0];
		if (!found) {
			setLabel("no model");
			throw new Error(
				want
					? `${want} isn't installed. Type /model to choose another.`
					: "Ollama has no chat models yet. Install one with `ollama pull`, then try again.",
			);
		}
		model = found;
		setLabel(model);
	}

	async function warm(): Promise<void> {
		warming?.abort();
		const controller = new AbortController();
		warming = controller;
		const warmed = model;
		setLabel(`${model}, loading`);
		try {
			for await (const _ of streamChat(base, {
				model,
				messages: [system, { role: "user", content: "Hi" }],
				format: STEP_FORMAT,
				maxTokens: 1,
				signal: controller.signal,
			}));
		} catch (err) {
			if (!controller.signal.aborted) throw err;
		} finally {
			if (warming === controller) warming = null;
			if (model === warmed && label.endsWith("loading")) setLabel(model);
		}
	}

	/** One reply from the model, and whether it ran out of room. */
	async function reply(
		messages: ChatMessage[],
		events: EngineEvents,
		signal: AbortSignal,
	): Promise<{ raw: string; cutOff: boolean }> {
		let raw = "";
		let shown = "";
		let cutOff = false;
		for await (const chunk of streamChat(base, {
			model,
			messages,
			format: STEP_FORMAT,
			maxTokens: MAX_REPLY_TOKENS,
			signal,
		})) {
			signal.throwIfAborted();
			raw += chunk.text;
			const text = partialAnswer(raw);
			if (text !== shown) {
				shown = text;
				events.onTextProgress(text);
			}
			if (chunk.doneReason === "length") cutOff = true;
		}
		signal.throwIfAborted();
		return { raw, cutOff };
	}

	async function act(
		{ name, args }: Step,
		events: EngineEvents,
		signal: AbortSignal,
	): Promise<{ output: string; denied: boolean; ok: boolean }> {
		const id = `call-${nextId++}`;
		let prepared: Prepared;
		try {
			prepared = TOOLS[name].prepare(args, options.directory);
		} catch (err) {
			const output = err instanceof Error ? err.message : String(err);
			events.onToolStart({ id, name, args });
			events.onToolEnd({ id, ok: false, summary: "not done", detail: output });
			return { output: `Error: ${output}`, denied: false, ok: false };
		}
		const call: ToolCall = { id, name, args: prepared.display };
		const key = prepared.approvalKey;
		if (key && !always.has(key)) {
			const answer = await events.askApproval(call);
			if (answer === "no") {
				events.onToolDenied(call);
				return {
					output:
						"The user said no. This was not done. Don't try it again. Ask what they want instead.",
					denied: true,
					ok: false,
				};
			}
			if (answer === "always") always.add(key);
		}
		events.onToolStart(call);
		let outcome: Outcome;
		try {
			outcome = await prepared.run(signal);
		} catch (err) {
			signal.throwIfAborted();
			const output = err instanceof Error ? err.message : String(err);
			outcome = { ok: false, output: `Error: ${output}`, detail: output };
		}
		events.onToolEnd({ id, ...outcome });
		return { output: outcome.output, denied: false, ok: outcome.ok };
	}

	return {
		get label() {
			return label;
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		async start() {
			try {
				await pickModel();
				await warm();
			} catch (err) {
				if (label !== "no model") setLabel("Ollama isn't responding");
				throw err;
			}
		},
		async models() {
			return { all: await listModels(base), current: model };
		},
		async setModel(name) {
			model = name;
			options.onModelChosen?.(name);
			await warm();
		},
		reset() {
			history = [];
			always.clear();
		},
		async send(text, events, signal) {
			await pickModel();
			if (!warming) setLabel(model);
			const turn: ChatMessage[] = [{ role: "user", content: text }];
			const seen = new Map<string, number>();
			let failing = false;
			let pushes = 0;
			try {
				for (let step = 0; step < MAX_STEPS; step++) {
					if (trim(history, turn, budget)) {
						events.onNotice(
							"The conversation got long, so the oldest parts were dropped.",
						);
					}
					const { raw, cutOff } = await reply(
						[system, ...history, ...turn],
						events,
						signal,
					);
					turn.push({ role: "assistant", content: raw });
					const next = parseStep(raw);
					if (!next || next.name === "answer") {
						// An engine that ignores the format may reply in plain words.
						const plain = raw.trim().startsWith("{") ? partialAnswer(raw) : raw;
						const said = String(next?.args.text ?? plain).trim();
						if (said) events.onText(said);
						if (cutOff) {
							events.onNotice(
								"The reply hit its length limit and was cut off. Try asking for a smaller step.",
							);
						} else if (!said) events.onNotice("The model sent an empty reply.");
						if (failing && !cutOff && pushes < MAX_PUSHES) {
							pushes++;
							turn.push({ role: "user", content: STILL_FAILING });
							continue;
						}
						return;
					}
					const key = JSON.stringify(next);
					const times = (seen.get(key) ?? 0) + 1;
					seen.set(key, times);
					if (times >= MAX_REPEATS) {
						events.onNotice(
							"Stopped, because the model kept repeating the same step.",
						);
						return;
					}
					const { output, denied, ok } = await act(next, events, signal);
					if (next.name === "run_command") failing = !ok;
					// After a change, running or reading the same thing again is progress.
					else if (ok && CHANGES.has(next.name)) seen.clear();
					turn.push({ role: "tool", content: output });
					if (denied) return;
				}
				events.onNotice(`Stopped after ${MAX_STEPS} steps.`);
			} finally {
				// Close the turn however it ended, or the next one would also try to
				// answer whatever was left open here.
				const last = turn[turn.length - 1];
				const step = last.role === "assistant" && parseStep(last.content);
				if (step && step.name !== "answer") {
					turn.push({ role: "tool", content: "Stopped before this finished." });
				}
				if (!step || step.name !== "answer") {
					turn.push({ role: "assistant", content: CLOSED });
				}
				history.push(...turn);
			}
		},
	};
}
