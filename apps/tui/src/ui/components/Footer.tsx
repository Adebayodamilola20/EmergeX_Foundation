import { Box } from "ink";
import React from "react";
import { MutedText } from "../../components/primitives/index.js";

export function Footer({ left, right }: { left: string; right: string }) {
	return (
		<Box flexGrow={1} justifyContent="space-between">
			<MutedText wrap="truncate-end">{left}</MutedText>
			<Box flexShrink={0} marginLeft={2}>
				<MutedText>{right}</MutedText>
			</Box>
		</Box>
	);
}
