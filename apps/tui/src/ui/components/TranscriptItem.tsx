import { Box } from "ink";
import React from "react";
import {
	AppText,
	ErrorText,
	MutedText,
} from "../../components/primitives/index.js";
import { ACCENT } from "../theme.js";
import type { Item } from "../transcript.js";
import { Markdown, Prose } from "./Markdown.js";
import { ToolRow } from "./ToolRow.js";
import { type HeaderInfo, Welcome } from "./Welcome.js";

interface Props {
	item: Item;
	header: HeaderInfo;
	width: number;
}

function Body({ item, header, width }: Props) {
	switch (item.kind) {
		case "header":
			return <Welcome header={header} width={width} />;
		case "user":
			return (
				<Box>
					<Box flexShrink={0} marginRight={1}>
						<AppText color={ACCENT}>{">"}</AppText>
					</Box>
					<Box flexDirection="column">
						{item.text.split("\n").map((line, i) => (
							<Prose
								key={i}
								spans={[{ style: "plain", text: line || " " }]}
								width={width - 2}
								bold
							/>
						))}
					</Box>
				</Box>
			);
		case "assistant":
			return <Markdown text={item.text} width={width} />;
		case "tool":
			return (
				<ToolRow
					call={item.call}
					status={item.status}
					summary={item.summary}
					detail={item.detail}
				/>
			);
		case "notice":
			return <MutedText wrap="wrap">{item.text}</MutedText>;
		case "error":
			return <ErrorText wrap="wrap">{item.text}</ErrorText>;
	}
}

export function TranscriptItem({ item, header, width }: Props) {
	return (
		<Box width={width} paddingX={2} marginTop={1}>
			<Body item={item} header={header} width={width - 4} />
		</Box>
	);
}
