/**
 * The model answers in steps: each reply is one JSON object that either uses a
 * tool or gives the answer. Ollama enforces the shape, because small models
 * otherwise tend to announce a tool call and then stop without making it.
 */

import { TOOLS } from "./tools.js";

export interface Step {
	name: string;
	args: Record<string, unknown>;
}

function shape(
	name: string,
	properties: Record<string, object>,
	required: string[],
) {
	return {
		type: "object",
		properties: {
			name: { type: "string", enum: [name] },
			arguments: { type: "object", properties, required },
		},
		required: ["name", "arguments"],
	};
}

export const STEP_FORMAT = {
	anyOf: [
		...Object.entries(TOOLS).map(([name, t]) =>
			shape(name, t.parameters, t.required),
		),
		shape("answer", { text: { type: "string" } }, ["text"]),
	],
};

export function parseStep(raw: string): Step | undefined {
	try {
		const { name, arguments: args } = JSON.parse(raw);
		const known = name === "answer" || Object.hasOwn(TOOLS, name);
		if (known && typeof args === "object" && args) return { name, args };
	} catch {}
	return undefined;
}

/** The answer's text so far, while its JSON is still arriving. */
export function partialAnswer(raw: string): string {
	const start = raw.match(
		/^\s*\{\s*"name"\s*:\s*"answer"\s*,\s*"arguments"\s*:\s*\{\s*"text"\s*:\s*"/,
	);
	if (!start) return "";
	const body =
		raw
			.slice(start[0].length)
			.match(/^(?:[^"\\]|\\u[0-9a-fA-F]{4}|\\[^u])*/)?.[0] ?? "";
	try {
		return JSON.parse(`"${body}"`);
	} catch {
		return "";
	}
}
