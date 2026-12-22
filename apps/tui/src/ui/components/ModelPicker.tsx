import { Box } from "ink";
import React from "react";
import { AppText } from "../../components/primitives/index.js";
import { ACCENT } from "../theme.js";
import { Choices } from "./Choices.js";

interface Props {
	models: string[];
	current: string;
	selected: number;
	width: number;
}

export function ModelPicker({ models, current, selected, width }: Props) {
	return (
		<Box
			width={width}
			flexDirection="column"
			borderStyle="round"
			borderColor={ACCENT}
			paddingX={1}
		>
			<AppText bold>Choose a model on this computer</AppText>
			<Choices
				labels={models.map((m) => (m === current ? `${m} (in use)` : m))}
				selected={selected}
			/>
		</Box>
	);
}
