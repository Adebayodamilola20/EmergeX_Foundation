import { Box } from "ink";
import React from "react";
import { AppText, MutedText } from "../../components/primitives/index.js";
import type { Command } from "../commands.js";
import type { Draft } from "../editor.js";
import { ACCENT } from "../theme.js";

const MAX_LINES = 8;

/** Keep long drafts from pushing the conversation off screen. */
function visibleLines(draft: Draft) {
	const lines: { text: string; cursor: number | null }[] = [];
	let offset = 0;
	let current = 0;
	for (const text of draft.text.split("\n")) {
		const here = draft.cursor >= offset && draft.cursor <= offset + text.length;
		if (here) current = lines.length;
		lines.push({ text, cursor: here ? draft.cursor - offset : null });
		offset += text.length + 1;
	}
	const start = Math.max(
		0,
		Math.min(current - MAX_LINES + 1, lines.length - MAX_LINES),
	);
	return lines.slice(start, start + MAX_LINES);
}

function Line({ text, cursor }: { text: string; cursor: number | null }) {
	if (cursor === null) return <AppText wrap="wrap">{text || " "}</AppText>;
	const under = String.fromCodePoint(text.codePointAt(cursor) ?? 32);
	return (
		<AppText wrap="wrap">
			{text.slice(0, cursor)}
			<AppText inverse>{under}</AppText>
			{text.slice(cursor + under.length)}
		</AppText>
	);
}

interface Props {
	draft: Draft;
	commands: Command[];
	selected: number;
}

export function Composer({ draft, commands, selected }: Props) {
	return (
		<Box flexDirection="column">
			<Box>
				<Box flexShrink={0} marginRight={1}>
					<AppText bold color={ACCENT}>
						{">"}
					</AppText>
				</Box>
				<Box flexDirection="column">
					{visibleLines(draft).map((l, i) => (
						<Line key={i} {...l} />
					))}
				</Box>
			</Box>
			{commands.length > 0 && (
				<Box flexDirection="column" marginTop={1} paddingLeft={2}>
					{commands.map((c, i) => (
						<AppText key={c.name} wrap="truncate-end">
							<AppText
								bold={i === selected}
								color={i === selected ? ACCENT : undefined}
							>
								{`/${c.name}`.padEnd(10)}
							</AppText>
							<MutedText>{c.description}</MutedText>
						</AppText>
					))}
				</Box>
			)}
		</Box>
	);
}
