import { Box } from "ink";
import React from "react";
import { AppText } from "../../components/primitives/index.js";
import type { ApprovalAnswer, ToolCall } from "../engine.js";
import { describeTool } from "../format.js";
import { ACCENT } from "../theme.js";
import { Diff } from "./ToolRow.js";

export const CHOICES: { answer: ApprovalAnswer; label: string }[] = [
	{ answer: "yes", label: "Yes" },
	{
		answer: "always",
		label: "Yes, and don't ask again for this kind of action",
	},
	{ answer: "no", label: "No" },
];

export function Approval({
	call,
	selected,
}: { call: ToolCall; selected: number }) {
	const { verb, target } = describeTool(call);
	return (
		<Box flexDirection="column">
			<AppText bold wrap="wrap">{`${verb} ${target}?`}</AppText>
			<Diff call={call} />
			<Box flexDirection="column" marginTop={1}>
				{CHOICES.map((c, i) => (
					<AppText
						key={c.answer}
						bold={i === selected}
						color={i === selected ? ACCENT : undefined}
					>
						{`${i === selected ? ">" : " "} ${i + 1}. ${c.label}`}
					</AppText>
				))}
			</Box>
		</Box>
	);
}
