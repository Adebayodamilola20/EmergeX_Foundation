import { Box } from "ink";
import React, { useEffect, useState } from "react";
import { AppText, MutedText } from "../../components/primitives/index.js";
import { layout } from "../editor.js";
import type { ToolCall } from "../engine.js";
import { ACCENT } from "../theme.js";
import { ToolRow } from "./ToolRow.js";

const MAX_ROWS = 6;
const FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";

interface Props {
	running: ToolCall[];
	startedAt: number;
	/** The reply so far. The end of it is shown until it's finished. */
	writing: string;
	width: number;
}

/** What's happening right now, and for how long. */
export function Working({ running, startedAt, writing, width }: Props) {
	const [tick, setTick] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => setTick((t) => t + 1), 120);
		return () => clearInterval(timer);
	}, []);
	const seconds = Math.floor((Date.now() - startedAt) / 1000);
	return (
		<Box flexDirection="column">
			{writing && (
				<Box flexDirection="column" marginBottom={1}>
					{layout({ text: writing, cursor: 0 }, width)
						.slice(-MAX_ROWS)
						.map((row, i) => (
							<AppText key={i} wrap="truncate-end">
								{row.text || " "}
							</AppText>
						))}
				</Box>
			)}
			{running.slice(-3).map((call) => (
				<ToolRow key={call.id} call={call} status="running" />
			))}
			<AppText>
				<AppText color={ACCENT}>{FRAMES[tick % FRAMES.length]}</AppText>
				<AppText> Working</AppText>
				<MutedText>{`  ${seconds}s`}</MutedText>
			</AppText>
		</Box>
	);
}
