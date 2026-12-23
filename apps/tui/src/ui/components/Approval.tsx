import { Box } from "ink";
import React from "react";
import { AppText, WarningText } from "../../components/primitives/index.js";
import { layout } from "../editor.js";
import type { ApprovalAnswer, ToolCall } from "../engine.js";
import { describeTool } from "../format.js";
import { Choices } from "./Choices.js";
import { Diff } from "./ToolRow.js";

export const ANSWERS: ApprovalAnswer[] = ["yes", "always", "no"];

function labels(call: ToolCall): string[] {
	return [
		"Yes",
		call.name === "run_command"
			? "Yes, and always allow this exact command"
			: "Yes, and allow all edits from now on",
		"No",
	];
}

const MAX_TITLE_ROWS = 4;
/** Rows needed for everything here except the diff. */
const OTHER_ROWS = 19;

interface Props {
	call: ToolCall;
	selected: number;
	width: number;
	/** Terminal height, so the choices always stay on screen. */
	height: number;
}

export function Approval({ call, selected, width, height }: Props) {
	const { verb, target } = describeTool(call);
	const title = layout({ text: `${verb} ${target}?`, cursor: 0 }, width - 4);
	const hidden = title.length - MAX_TITLE_ROWS;
	return (
		<Box
			width={width}
			flexDirection="column"
			borderStyle="round"
			borderColor="yellow"
			paddingX={1}
		>
			{title.slice(0, MAX_TITLE_ROWS).map((row, i) => (
				<AppText key={i} bold wrap="truncate-end">
					{row.text}
				</AppText>
			))}
			{hidden > 0 && (
				<WarningText>{`${hidden} more lines not shown`}</WarningText>
			)}
			<Diff call={call} maxLines={Math.max(2, height - OTHER_ROWS)} />
			<Box marginTop={1}>
				<Choices labels={labels(call)} selected={selected} />
			</Box>
		</Box>
	);
}
