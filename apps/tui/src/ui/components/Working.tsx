import { Box } from "ink";
import React, { useEffect, useState } from "react";
import { AppText, MutedText } from "../../components/primitives/index.js";
import type { ToolCall } from "../engine.js";
import { ACCENT } from "../theme.js";
import { ToolRow } from "./ToolRow.js";

const FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";

interface Props {
	running: ToolCall[];
	startedAt: number;
}

/** What's happening right now, and for how long. */
export function Working({ running, startedAt }: Props) {
	const [tick, setTick] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => setTick((t) => t + 1), 120);
		return () => clearInterval(timer);
	}, []);
	const seconds = Math.floor((Date.now() - startedAt) / 1000);
	return (
		<Box flexDirection="column">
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
