import { Box } from "ink";
import React from "react";
import { AppText } from "../../components/primitives/index.js";
import { ACCENT } from "../theme.js";

const MAX_SHOWN = 9;

/** A numbered list to pick from. */
export function Choices({
	labels,
	selected,
}: { labels: string[]; selected: number }) {
	const start = Math.max(0, selected - MAX_SHOWN + 1);
	return (
		<Box flexDirection="column">
			{labels.slice(start, start + MAX_SHOWN).map((label, i) => {
				const n = start + i;
				return (
					<AppText
						key={label}
						bold={n === selected}
						color={n === selected ? ACCENT : undefined}
						wrap="truncate-end"
					>
						{`${n === selected ? ">" : " "} ${n + 1}. ${label}`}
					</AppText>
				);
			})}
		</Box>
	);
}
