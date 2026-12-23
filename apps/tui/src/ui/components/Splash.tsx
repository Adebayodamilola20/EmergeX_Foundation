import { Box, useApp, useInput, useStdout } from "ink";
import React, { useEffect, useState } from "react";
import { AppText, MutedText } from "../../components/primitives/index.js";
import { LOGO, LOGO_WIDTH } from "../logo.js";
import { ACCENT } from "../theme.js";

export const SPLASH_MS = 5000;
const FRAME_MS = 60;

interface Props {
	onQuit(): void;
}

/** The opening screen. The logo lights up as the bar fills; any key skips it. */
export function Splash({ onQuit }: Props) {
	const { exit } = useApp();
	const { stdout } = useStdout();
	const [startedAt] = useState(Date.now);
	const [progress, setProgress] = useState(0);

	useEffect(() => {
		const timer = setInterval(() => {
			const next = Math.min(1, (Date.now() - startedAt) / SPLASH_MS);
			setProgress(next);
			if (next === 1) exit();
		}, FRAME_MS);
		return () => clearInterval(timer);
	}, [startedAt, exit]);

	useInput((input, key) => {
		if (key.ctrl && input === "c") onQuit();
		exit();
	});

	const columns = stdout.columns || 80;
	const big = columns >= LOGO_WIDTH + 4;
	const art = big ? LOGO : ["E M E R G E X"];
	const artWidth = art[0].length;
	// The logo finishes a little before the bar, so it's seen fully lit.
	const lit = Math.round(artWidth * Math.min(1, progress * 1.25));
	const barWidth = Math.min(30, columns - 4);
	const filled = Math.round(barWidth * progress);

	return (
		<Box
			width={columns}
			height={(stdout.rows || 24) - 1}
			flexDirection="column"
			alignItems="center"
			justifyContent="center"
		>
			<Box flexDirection="column">
				{art.map((line) => (
					<AppText key={line} wrap="truncate-end">
						<AppText bold color={ACCENT}>
							{line.slice(0, lit)}
						</AppText>
						<AppText dimColor>{line.slice(lit)}</AppText>
					</AppText>
				))}
			</Box>
			<Box marginTop={2}>
				<AppText color={ACCENT}>{"━".repeat(filled)}</AppText>
				<MutedText>{"─".repeat(barWidth - filled)}</MutedText>
			</Box>
			<Box marginTop={1}>
				<MutedText>{`Loading ${Math.round(progress * 100)}%`}</MutedText>
			</Box>
		</Box>
	);
}
