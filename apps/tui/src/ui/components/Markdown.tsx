import { Box } from "ink";
import React from "react";
import { AppText } from "../../components/primitives/index.js";
import { type Span, parseBlocks, parseSpans, wrapSpans } from "../format.js";

interface ProseProps {
	spans: Span[];
	width: number;
	bold?: boolean;
}

export function Prose({ spans, width, bold = false }: ProseProps) {
	return (
		<Box flexDirection="column">
			{wrapSpans(spans, width).map((line, i) => (
				<AppText key={i} wrap="wrap">
					{line.map((s, j) => (
						<AppText
							key={j}
							bold={bold || s.style === "bold"}
							color={s.style === "code" ? "cyan" : undefined}
						>
							{s.text}
						</AppText>
					))}
				</AppText>
			))}
		</Box>
	);
}

export function Markdown({ text, width }: { text: string; width: number }) {
	return (
		<Box flexDirection="column">
			{parseBlocks(text).map((b, i) => {
				switch (b.kind) {
					case "blank":
						return <Box key={i} height={1} />;
					case "heading":
						return (
							<Prose key={i} spans={parseSpans(b.text)} width={width} bold />
						);
					case "code":
						return (
							<Box key={i} paddingLeft={2}>
								<AppText color="cyan">{b.text || " "}</AppText>
							</Box>
						);
					case "bullet":
						return (
							<Box key={i} paddingLeft={b.indent}>
								<Box flexShrink={0} marginRight={1}>
									<AppText>{b.marker}</AppText>
								</Box>
								<Prose
									spans={parseSpans(b.text)}
									width={width - b.indent - b.marker.length - 1}
								/>
							</Box>
						);
					default:
						return <Prose key={i} spans={parseSpans(b.text)} width={width} />;
				}
			})}
		</Box>
	);
}
