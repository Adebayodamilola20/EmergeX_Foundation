/** Text editing for the prompt. Pure, so it can be tested without a terminal. */

export interface Draft {
	text: string;
	cursor: number;
}

export const EMPTY: Draft = { text: "", cursor: 0 };

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Offsets where the cursor may rest, so emoji and accents move as one. */
function stops(text: string): number[] {
	return [...Array.from(segmenter.segment(text), (s) => s.index), text.length];
}

export function insert(d: Draft, s: string): Draft {
	return {
		text: d.text.slice(0, d.cursor) + s + d.text.slice(d.cursor),
		cursor: d.cursor + s.length,
	};
}

export function left(d: Draft): Draft {
	return {
		...d,
		cursor:
			stops(d.text)
				.filter((i) => i < d.cursor)
				.pop() ?? 0,
	};
}

export function right(d: Draft): Draft {
	return {
		...d,
		cursor: stops(d.text).find((i) => i > d.cursor) ?? d.text.length,
	};
}

export function lineStart(d: Draft): Draft {
	return { ...d, cursor: d.text.slice(0, d.cursor).lastIndexOf("\n") + 1 };
}

export function lineEnd(d: Draft): Draft {
	const next = d.text.indexOf("\n", d.cursor);
	return { ...d, cursor: next === -1 ? d.text.length : next };
}

export function wordLeft(d: Draft): Draft {
	const before = d.text.slice(0, d.cursor).replace(/\S*\s*$/, "");
	return { ...d, cursor: before.length };
}

export function wordRight(d: Draft): Draft {
	const skipped = d.text.slice(d.cursor).match(/^\s*\S*/)?.[0].length ?? 0;
	return { ...d, cursor: d.cursor + skipped };
}

/** Remove everything between the cursor and where `move` would put it. */
export function deleteTo(d: Draft, move: (d: Draft) => Draft): Draft {
	const to = move(d).cursor;
	const start = Math.min(to, d.cursor);
	const end = Math.max(to, d.cursor);
	return { text: d.text.slice(0, start) + d.text.slice(end), cursor: start };
}

/** Move by one line, or return null at the edge so the caller can use history. */
export function vertical(d: Draft, direction: -1 | 1): Draft | null {
	const start = lineStart(d).cursor;
	const column = d.cursor - start;
	if (direction === -1) {
		if (start === 0) return null;
		const previous = lineStart({ ...d, cursor: start - 1 }).cursor;
		return { ...d, cursor: Math.min(previous + column, start - 1) };
	}
	const end = lineEnd(d).cursor;
	if (end === d.text.length) return null;
	const nextEnd = lineEnd({ ...d, cursor: end + 1 }).cursor;
	return { ...d, cursor: Math.min(end + 1 + column, nextEnd) };
}

export interface Chunk {
	text: string;
	submit: boolean;
	pasting: boolean;
}

/**
 * Make sense of a chunk of raw input. Pasted newlines are text; a return typed
 * quickly after other characters can share their chunk and still means "send".
 */
export function readChunk(raw: string, pasting: boolean): Chunk {
	let s = raw;
	let inPaste = pasting;
	let sawPaste = pasting;
	if (/\x1b?\[200~/.test(s)) {
		s = s.replace(/\x1b?\[200~/g, "");
		inPaste = true;
		sawPaste = true;
	}
	if (/\x1b?\[201~/.test(s)) {
		s = s.replace(/\x1b?\[201~/g, "");
		inPaste = false;
	}
	const submit = !sawPaste && s.length > 1 && s.endsWith("\r");
	if (submit) s = s.slice(0, -1);
	s = s
		.replace(/\r\n?/g, "\n")
		.replace(/\t/g, "  ")
		.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "");
	return { text: s, submit, pasting: inPaste };
}
