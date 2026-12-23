import { Box } from "ink";
import React from "react";
import { AppText, MutedText } from "../../components/primitives/index.js";
import { LOGO, LOGO_WIDTH } from "../logo.js";
import { ACCENT } from "../theme.js";

export interface HeaderInfo {
	version: string;
	directory: string;
	branch?: string;
}

const START = [
	["Ask", "explain how this project works"],
	["Fix", "find out why the tests are failing"],
	["Build", "add a dark mode setting"],
];

const KEYS = [
	["/", "commands"],
	["alt+enter", "new line"],
	["esc", "stop a reply"],
];

function Column({
	title,
	rows,
	labelWidth,
}: { title: string; rows: string[][]; labelWidth: number }) {
	return (
		<Box flexDirection="column">
			<AppText bold>{title}</AppText>
			{rows.map(([label, text]) => (
				<AppText key={label} wrap="truncate-end">
					<AppText color={ACCENT}>{label.padEnd(labelWidth)}</AppText>
					<MutedText>{text}</MutedText>
				</AppText>
			))}
		</Box>
	);
}

/** The panel at the top of a new conversation. */
export function Welcome({
	header,
	width,
}: { header: HeaderInfo; width: number }) {
	const roomy = width >= LOGO_WIDTH + 6;
	return (
		<Box
			width={width}
			flexDirection="column"
			borderStyle="round"
			borderColor={ACCENT}
			paddingX={2}
			paddingY={roomy ? 1 : 0}
		>
			{roomy ? (
				LOGO.map((line) => (
					<AppText key={line} bold color={ACCENT}>
						{line}
					</AppText>
				))
			) : (
				<AppText bold color={ACCENT}>
					EMERGEX
				</AppText>
			)}
			<Box marginTop={roomy ? 1 : 0}>
				<MutedText wrap="truncate-middle">
					{[`v${header.version}`, header.directory, header.branch]
						.filter(Boolean)
						.join("  ·  ")}
				</MutedText>
			</Box>
			<Box marginTop={1} flexDirection={roomy ? "row" : "column"}>
				<Column title="Try asking" rows={START} labelWidth={7} />
				<Box marginLeft={roomy ? 4 : 0} marginTop={roomy ? 0 : 1}>
					<Column title="Keys" rows={KEYS} labelWidth={11} />
				</Box>
			</Box>
		</Box>
	);
}
