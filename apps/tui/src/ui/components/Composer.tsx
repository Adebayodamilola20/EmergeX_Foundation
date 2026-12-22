import { Box } from "ink";
import React from "react";
import { AppText, MutedText } from "../../components/primitives/index.js";
import type { Command } from "../commands.js";
import { type Draft, type Row, layout, windowRows } from "../editor.js";
import { ACCENT } from "../theme.js";

const MAX_ROWS = 8;

function InputRow({ text, cursor }: Row) {
	if (cursor === null) {
		return <AppText wrap="truncate-end">{text || " "}</AppText>;
	}
	const under = String.fromCodePoint(text.codePointAt(cursor) ?? 32);
	return (
		<AppText wrap="truncate-end">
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
	width: number;
}

export function Composer({ draft, commands, selected, width }: Props) {
	return (
		<Box flexDirection="column">
			<Box>
				<Box flexShrink={0} marginRight={1}>
					<AppText bold color={ACCENT}>
						{">"}
					</AppText>
				</Box>
				<Box flexDirection="column">
					{/* Room for the prompt mark, and for the cursor after the last letter. */}
					{windowRows(layout(draft, width - 3), MAX_ROWS).map((row, i) => (
						<InputRow key={i} text={row.text} cursor={row.cursor} />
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
