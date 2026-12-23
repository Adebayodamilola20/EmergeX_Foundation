/**
 * The only thing the UI knows about whatever answers the user.
 *
 * local/engine.ts talks to a real model. preview-engine.ts is a scripted sample.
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
	/** A finished piece of the reply. */
	onText(text: string): void;
	/** The piece being written, in full so far. */
	onTextProgress(text: string): void;
	/** Something the user should know that the model didn't say. */
	onNotice(text: string): void;
	onToolStart(call: ToolCall): void;
	onToolEnd(result: ToolResult): void;
	/** The user said no, so the tool never started. */
	onToolDenied(call: ToolCall): void;
	/** Resolves once the user has answered. Rejects if the turn is stopped. */
	askApproval(call: ToolCall): Promise<ApprovalAnswer>;
}

export interface Engine {
	/** Shown in the footer. Can change; see subscribe. */
	readonly label: string;
	/** Be told when the label changes. Returns a function to stop. */
	subscribe(listener: () => void): () => void;
	/** Models to choose from, if this engine has a choice. */
	models?(): Promise<{ all: string[]; current: string }>;
	setModel?(name: string): Promise<void>;
	send(text: string, events: EngineEvents, signal: AbortSignal): Promise<void>;
	/** Forget the conversation so far. */
	reset(): void;
}
