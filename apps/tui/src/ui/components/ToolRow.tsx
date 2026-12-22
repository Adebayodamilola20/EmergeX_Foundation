import { Box } from "ink";
import React from "react";
import { AppText, MutedText } from "../../components/primitives/index.js";
import type { ToolCall } from "../engine.js";
import { describeTool, diffOf } from "../format.js";
import type { ToolStatus } from "../transcript.js";

const MAX_LINES = 12;

const DOT = {
	ok: { color: "green", dimColor: false },
	failed: { color: "red", dimColor: false },
	stopped: { color: undefined, dimColor: true },
	denied: { color: undefined, dimColor: true },
	running: { color: "yellow", dimColor: false },
} as const;

export function Diff({
	call,
	maxLines = MAX_LINES,
}: { call: ToolCall; maxLines?: number }) {
	const limit = Math.min(maxLines, MAX_LINES);
	const lines = diffOf(call);
	if (lines.length === 0) return null;
	const hidden = lines.length - limit;
	return (
		<Box flexDirection="column" paddingLeft={4}>
			{lines.slice(0, limit).map((l, i) => (
				<AppText
					key={i}
					color={l.sign === "+" ? "green" : "red"}
					wrap="truncate-end"
				>
					{`${l.sign} ${l.text}`}
				</AppText>
			))}
			{hidden > 0 && <MutedText>{`${hidden} more lines`}</MutedText>}
		</Box>
	);
}

interface Props {
	call: ToolCall;
	status: ToolStatus | "running";
	summary?: string;
	detail?: string;
}

export function ToolRow({ call, status, summary, detail }: Props) {
	const { verb, target } = describeTool(call);
	const note =
		status === "stopped"
			? "stopped"
			: status === "denied"
				? "not done, you said no"
				: summary;
	return (
		<Box flexDirection="column">
			<Box>
				<Box flexShrink={0} marginRight={1}>
					<AppText {...DOT[status]}>●</AppText>
				</Box>
				<Box flexShrink={0} marginRight={1}>
					<AppText bold>{verb}</AppText>
				</Box>
				<AppText wrap="truncate-end">{target}</AppText>
				{note && (
					<Box flexShrink={0} marginLeft={2}>
						<MutedText color={status === "failed" ? "red" : undefined}>
							{note}
						</MutedText>
					</Box>
				)}
			</Box>
			{status === "ok" && <Diff call={call} />}
			{detail && (
				<Box paddingLeft={4}>
					<MutedText wrap="wrap">
						{detail.split("\n").slice(0, MAX_LINES).join("\n")}
					</MutedText>
				</Box>
			)}
		</Box>
	);
}
