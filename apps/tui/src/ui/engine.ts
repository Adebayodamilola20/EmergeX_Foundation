/**
 * The only thing the UI knows about whatever answers the user.
 *
 * Shapes follow AgentEventCallbacks in packages/emergex/types.ts, which reports
 * whole steps rather than tokens, so a real agent can be adapted to this later.
 */

export type ApprovalAnswer = "yes" | "always" | "no";

export interface ToolCall {
	id: string;
	name: string;
	args: Record<string, unknown>;
}

export interface ToolResult {
	id: string;
	ok: boolean;
	/** Short outcome shown at the end of the row, such as "12 passed". */
	summary?: string;
	/** Output worth showing under the row, used mainly for failures. */
	detail?: string;
}

export interface EngineEvents {
	onText(text: string): void;
	onToolStart(call: ToolCall): void;
	onToolEnd(result: ToolResult): void;
	/** Resolves once the user has answered. Rejects if the turn is stopped. */
	askApproval(call: ToolCall): Promise<ApprovalAnswer>;
}

export interface Engine {
	/** Shown in the footer. */
	label: string;
	send(text: string, events: EngineEvents, signal: AbortSignal): Promise<void>;
	/** Forget the conversation so far. */
	reset(): void;
}
