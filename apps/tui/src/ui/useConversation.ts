import { useCallback, useReducer, useRef, useState } from "react";
import type { ApprovalAnswer, Engine, ToolCall } from "./engine.js";
import { type NewItem, initialState, reduce } from "./transcript.js";

export interface PendingApproval {
	call: ToolCall;
	askedAt: number;
	answer(a: ApprovalAnswer): void;
}

/** Runs turns against an engine and keeps the transcript in step with it. */
export function useConversation(engine: Engine, notices: string[]) {
	const [state, dispatch] = useReducer(reduce, notices, initialState);
	const [approval, setApproval] = useState<PendingApproval | null>(null);
	const turn = useRef<AbortController | null>(null);

	const send = useCallback(
		async (text: string) => {
			if (turn.current) return;
			const controller = new AbortController();
			const { signal } = controller;
			turn.current = controller;
			// A stopped engine may still report back. Nothing it says counts.
			const live =
				<A extends unknown[]>(fn: (...args: A) => void) =>
				(...args: A) => {
					if (!signal.aborted) fn(...args);
				};
			dispatch({ type: "send", text, at: Date.now() });
			try {
				await engine.send(
					text,
					{
						onText: live((t) => dispatch({ type: "said", text: t })),
						onTextProgress: live((t) =>
							dispatch({ type: "progress", text: t }),
						),
						onNotice: live((t) =>
							dispatch({ type: "add", item: { kind: "notice", text: t } }),
						),
						onToolDenied: live((call) =>
							dispatch({
								type: "add",
								item: { kind: "tool", call, status: "denied" },
							}),
						),
						onToolStart: live((call) => dispatch({ type: "tool-start", call })),
						onToolEnd: live((result) => dispatch({ type: "tool-end", result })),
						askApproval: (call) =>
							new Promise((resolve, reject) => {
								if (signal.aborted) return reject(signal.reason);
								const onAbort = () => reject(signal.reason);
								signal.addEventListener("abort", onAbort, { once: true });
								setApproval({
									call,
									askedAt: Date.now(),
									answer(a) {
										signal.removeEventListener("abort", onAbort);
										setApproval(null);
										resolve(a);
									},
								});
							}),
					},
					signal,
				);
			} catch (err) {
				live(() => {
					const text = err instanceof Error ? err.message : String(err);
					dispatch({ type: "add", item: { kind: "error", text } });
				})();
			}
			if (turn.current === controller) {
				turn.current = null;
				dispatch({ type: "finish" });
			}
		},
		[engine],
	);

	/** Returns false if there was nothing to stop. */
	const stop = useCallback(() => {
		if (!turn.current) return false;
		turn.current.abort(new Error("Stopped"));
		turn.current = null;
		setApproval(null);
		dispatch({ type: "stop" });
		return true;
	}, []);

	const clear = useCallback(() => {
		engine.reset();
		dispatch({ type: "clear" });
	}, [engine]);

	const add = useCallback(
		(item: NewItem) => dispatch({ type: "add", item }),
		[],
	);

	const isBusy = useCallback(() => turn.current !== null, []);

	return { state, approval, send, stop, clear, add, isBusy };
}
