/** Turns tool calls and replies into things the components can draw. */

import type { ToolCall } from "./engine.js";

const VERBS: Record<string, string> = {
	read_file: "Read",
	write_file: "Write",
	edit_file: "Edit",
	append_file: "Add to",
	list_files: "List",
	run_command: "Run",
	search: "Search",
	web_search: "Search",
	web_fetch: "Fetch",
};

const str = (v: unknown) => (typeof v === "string" ? v : "");

export function describeTool(call: ToolCall): { verb: string; target: string } {
	const { path, command, query, url } = call.args;
	const words = call.name.replace(/_/g, " ");
	return {
		verb: call.args.replaces
			? "Replace"
			: (VERBS[call.name] ?? words.charAt(0).toUpperCase() + words.slice(1)),
		target: (str(path) || str(command) || str(query) || str(url)).replace(
			/\s*\n\s*/g,
			" ",
		),
	};
}

export interface DiffLine {
	sign: "+" | "-";
	text: string;
}

export function diffOf(call: ToolCall): DiffLine[] {
	const lines = (sign: "+" | "-", v: unknown): DiffLine[] =>
		str(v)
			? str(v)
					.replace(/\n$/, "")
					.split("\n")
					.map((text) => ({ sign, text }))
			: [];
	if (call.name === "edit_file" || call.name === "append_file") {
		return [...lines("-", call.args.oldText), ...lines("+", call.args.newText)];
	}
	return call.name === "write_file" ? lines("+", call.args.content) : [];
}

export type Block =
	| { kind: "text" | "heading" | "code"; text: string }
	| { kind: "bullet"; marker: string; indent: number; text: string }
	| { kind: "blank" };

/** The small part of markdown that models use most. */
export function parseBlocks(source: string): Block[] {
	const blocks: Block[] = [];
	let inCode = false;
	for (const line of source.trim().split("\n")) {
		if (/^\s*```/.test(line)) {
			inCode = !inCode;
			continue;
		}
		if (inCode) {
			blocks.push({ kind: "code", text: line });
			continue;
		}
		const heading = line.match(/^#{1,6}\s+(.*)/);
		const bullet = line.match(/^(\s*)([-*]|\d+[.)])\s+(.*)/);
		if (!line.trim()) blocks.push({ kind: "blank" });
		else if (heading) blocks.push({ kind: "heading", text: heading[1] });
		else if (bullet) {
			const marker = /\d/.test(bullet[2]) ? bullet[2] : "-";
			blocks.push({
				kind: "bullet",
				marker,
				indent: bullet[1].length,
				text: bullet[3],
			});
		} else blocks.push({ kind: "text", text: line });
	}
	return blocks;
}

export interface Span {
	style: "plain" | "bold" | "code";
	text: string;
}

export function parseSpans(text: string): Span[] {
	return text
		.split(/(\*\*[^*]+\*\*|`[^`]+`)/)
		.filter(Boolean)
		.map((part): Span => {
			if (/^\*\*[^*]+\*\*$/.test(part))
				return { style: "bold", text: part.slice(2, -2) };
			if (/^`[^`]+`$/.test(part))
				return { style: "code", text: part.slice(1, -1) };
			return { style: "plain", text: part };
		});
}

/**
 * Wrap styled text by words. Ink's own wrapping can leave the space between two
 * words at the start of the next line, which makes the left edge look ragged.
 */
export function wrapSpans(spans: Span[], width: number): Span[][] {
	const lines: Span[][] = [[]];
	let used = 0;
	let word: Span[] = [];
	let gap: Span | null = null;

	const flush = () => {
		if (word.length === 0) return;
		const size = word.reduce((n, s) => n + Bun.stringWidth(s.text), 0);
		const gapSize = gap ? gap.text.length : 0;
		if (used > 0 && used + gapSize + size > width) {
			lines.push([]);
			used = 0;
		} else if (gap) {
			lines[lines.length - 1].push(gap);
			used += gapSize;
		}
		lines[lines.length - 1].push(...word);
		used += size;
		word = [];
		gap = null;
	};

	for (const span of spans) {
		for (const text of span.text.split(/(\s+)/).filter(Boolean)) {
			if (/^\s+$/.test(text)) {
				flush();
				gap = { style: span.style, text };
			} else {
				word.push({ style: span.style, text });
			}
		}
	}
	flush();
	return lines;
}
