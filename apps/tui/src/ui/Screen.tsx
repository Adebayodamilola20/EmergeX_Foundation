import { Static, useApp, useInput, useStdout } from "ink";
import React, {
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { Stack } from "../components/primitives/index.js";
import { HELP, matchCommands } from "./commands.js";
import { ANSWERS, Approval } from "./components/Approval.js";
import { Composer } from "./components/Composer.js";
import { Footer } from "./components/Footer.js";
import { ModelPicker } from "./components/ModelPicker.js";
import { TranscriptItem } from "./components/TranscriptItem.js";
import type { HeaderInfo } from "./components/Welcome.js";
import { Working } from "./components/Working.js";
import * as edit from "./editor.js";
import type { Engine } from "./engine.js";
import { MAX_WIDTH } from "./theme.js";
import { useConversation } from "./useConversation.js";

/** Ignore keys briefly when a question appears, in case someone is mid-word. */
const APPROVAL_GUARD_MS = 400;
const EXIT_WINDOW_MS = 2000;
const RESIZE_SETTLE_MS = 150;
/** Clears what is visible, but keeps the terminal's scrollback. */
const CLEAR_SCREEN = "\x1b[2J\x1b[H";

interface Props {
	engine: Engine;
	header: HeaderInfo;
	notices?: string[];
	/** Settles when the engine is ready, or explains why it isn't. */
	startup?: Promise<void>;
}

export function Screen({ engine, header, notices = [], startup }: Props) {
	const { exit } = useApp();
	const { stdout } = useStdout();
	const chat = useConversation(engine, notices);
	const { state, approval } = chat;
	const busy = state.startedAt !== null;
	const label = useSyncExternalStore(engine.subscribe, () => engine.label);

	const { add } = chat;
	const report = (err: unknown) =>
		add({
			kind: "error",
			text: err instanceof Error ? err.message : String(err),
		});
	useEffect(() => {
		startup?.catch((err: Error) => add({ kind: "error", text: err.message }));
	}, [startup, add]);

	const [picker, setPicker] = useState<{
		all: string[];
		current: string;
	} | null>(null);

	const [columns, setColumns] = useState(stdout.columns || 80);
	const [height, setHeight] = useState(stdout.rows || 24);
	// Terminals re-wrap boxes when the window narrows, which leaves broken borders
	// behind. Once resizing settles, draw the conversation again at the new width.
	const [redraws, setRedraws] = useState(0);
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let width = stdout.columns;
		let changed = false;
		const onResize = () => {
			setColumns(stdout.columns || 80);
			setHeight(stdout.rows || 24);
			changed ||= stdout.columns !== width;
			width = stdout.columns;
			if (!changed) return;
			clearTimeout(timer);
			timer = setTimeout(() => {
				changed = false;
				stdout.write(CLEAR_SCREEN);
				setRedraws((n) => n + 1);
			}, RESIZE_SETTLE_MS);
		};
		stdout.on("resize", onResize);
		return () => {
			clearTimeout(timer);
			stdout.off("resize", onResize);
		};
	}, [stdout]);
	const width = Math.min(columns, MAX_WIDTH);

	// The ref is the truth: several keys can arrive before React renders once.
	const draftRef = useRef(edit.EMPTY);
	const [draft, showDraft] = useState(edit.EMPTY);
	const selectedRef = useRef(0);
	const [selected, showSelected] = useState(0);
	const select = (n: number) => {
		selectedRef.current = n;
		showSelected(n);
	};
	const setDraft = (d: edit.Draft) => {
		if (d.text !== draftRef.current.text) select(0);
		draftRef.current = d;
		showDraft(d);
	};

	const pasting = useRef(false);
	const history = useRef<string[]>([]);
	const historyAt = useRef(0);
	const unsent = useRef("");

	const [exitArmed, setExitArmed] = useState(false);
	useEffect(() => {
		if (!exitArmed) return;
		const timer = setTimeout(() => setExitArmed(false), EXIT_WINDOW_MS);
		return () => clearTimeout(timer);
	}, [exitArmed]);

	useEffect(() => {
		if (!approval) return;
		selectedRef.current = 0;
		showSelected(0);
	}, [approval]);

	const commands = busy ? [] : matchCommands(draft.text);

	function runCommand(name: string) {
		if (name === "exit") exit();
		else if (name === "help") chat.add({ kind: "assistant", text: HELP });
		else if (name === "clear") {
			stdout.write(CLEAR_SCREEN);
			chat.clear();
		} else if (name === "model") void openPicker();
		else {
			chat.add({
				kind: "notice",
				text: `There's no /${name} command. Type / to see them all.`,
			});
		}
	}

	async function openPicker() {
		if (!engine.models) {
			return add({ kind: "notice", text: "The preview has no models." });
		}
		try {
			const models = await engine.models();
			if (models.all.length === 0) {
				return add({
					kind: "notice",
					text: "Ollama has no chat models yet. Install one with `ollama pull`.",
				});
			}
			if (chat.isBusy()) return;
			select(Math.max(0, models.all.indexOf(models.current)));
			setPicker(models);
		} catch (err) {
			report(err);
		}
	}

	/** Shared keys for lists. Returns the chosen row, or null if none yet. */
	function choose(
		count: number,
		input: string,
		key: { upArrow: boolean; downArrow: boolean; return: boolean },
	): number | null {
		const now = selectedRef.current;
		if (key.upArrow) select((now + count - 1) % count);
		else if (key.downArrow) select((now + 1) % count);
		else if (key.return) return now;
		else if (/^[1-9]$/.test(input) && Number(input) <= count) {
			return Number(input) - 1;
		}
		return null;
	}

	function submit() {
		const text = draftRef.current.text.trim();
		// While a reply is running, the draft stays put until it can be sent.
		if (!text || chat.isBusy()) return;
		const match = matchCommands(text)[selectedRef.current];
		const command = text.match(/^\/(\S*)$/)?.[1];
		if (history.current.at(-1) !== text) history.current.push(text);
		historyAt.current = history.current.length;
		setDraft(edit.EMPTY);
		if (command !== undefined) runCommand(match?.name ?? command);
		else void chat.send(text);
	}

	function browseHistory(direction: -1 | 1) {
		const next = historyAt.current + direction;
		if (next < 0 || next > history.current.length) return;
		if (historyAt.current === history.current.length)
			unsent.current = draftRef.current.text;
		historyAt.current = next;
		const text = history.current[next] ?? unsent.current;
		setDraft({ text, cursor: text.length });
	}

	useInput((input, key) => {
		const d = draftRef.current;

		if (key.ctrl && input === "c") {
			if (chat.stop()) return;
			if (picker) return setPicker(null);
			if (d.text) return setDraft(edit.EMPTY);
			if (exitArmed) return exit();
			return setExitArmed(true);
		}
		if (exitArmed) setExitArmed(false);

		if (approval) {
			if (Date.now() - approval.askedAt < APPROVAL_GUARD_MS) return;
			if (key.escape) return approval.answer("no");
			const picked = choose(ANSWERS.length, input, key);
			if (picked !== null) approval.answer(ANSWERS[picked]);
			return;
		}

		if (picker) {
			if (key.escape) return setPicker(null);
			const picked = choose(picker.all.length, input, key);
			if (picked === null) return;
			setPicker(null);
			const name = picker.all[picked];
			if (name === picker.current) return;
			add({ kind: "notice", text: `Now using ${name}.` });
			engine.setModel?.(name).catch(report);
			return;
		}

		if (key.escape) {
			chat.stop();
			return;
		}
		if (key.return) {
			if (pasting.current || key.meta || key.shift)
				return setDraft(edit.insert(d, "\n"));
			return submit();
		}
		const offered = chat.isBusy() ? [] : matchCommands(d.text);
		if (key.tab) {
			const match = offered[selectedRef.current];
			if (match)
				setDraft({ text: `/${match.name}`, cursor: match.name.length + 1 });
			return;
		}
		if (key.upArrow || key.downArrow) {
			const direction = key.upArrow ? -1 : 1;
			if (offered.length > 0 && historyAt.current === history.current.length) {
				const count = offered.length;
				return select((selectedRef.current + direction + count) % count);
			}
			const moved = edit.vertical(d, direction);
			return moved ? setDraft(moved) : browseHistory(direction);
		}
		if (key.leftArrow)
			return setDraft(key.meta || key.ctrl ? edit.wordLeft(d) : edit.left(d));
		if (key.rightArrow)
			return setDraft(key.meta || key.ctrl ? edit.wordRight(d) : edit.right(d));
		if (key.home) return setDraft(edit.lineStart(d));
		if (key.end) return setDraft(edit.lineEnd(d));
		// Macs send "delete" for the backspace key, so both remove to the left.
		if (key.backspace || key.delete) {
			return setDraft(edit.deleteTo(d, key.meta ? edit.wordLeft : edit.left));
		}
		if (key.ctrl) {
			if (input === "a") setDraft(edit.lineStart(d));
			else if (input === "e") setDraft(edit.lineEnd(d));
			else if (input === "u") setDraft(edit.deleteTo(d, edit.lineStart));
			else if (input === "k") setDraft(edit.deleteTo(d, edit.lineEnd));
			else if (input === "w") setDraft(edit.deleteTo(d, edit.wordLeft));
			else if (input === "d" && !d.text) {
				chat.stop();
				exit();
			}
			return;
		}
		if (key.meta) {
			if (input === "b") setDraft(edit.wordLeft(d));
			else if (input === "f") setDraft(edit.wordRight(d));
			return;
		}

		const chunk = edit.readChunk(input, pasting.current);
		pasting.current = chunk.pasting;
		if (chunk.text) setDraft(edit.insert(d, chunk.text));
		if (chunk.submit) submit();
	});

	const hint = exitArmed
		? "ctrl+c again to exit"
		: approval
			? "enter to choose, esc for no"
			: picker
				? "enter to choose, esc to close"
				: busy
					? "esc to stop"
					: "/ for commands";

	return (
		<>
			<Static key={`${state.epoch}-${redraws}`} items={state.items}>
				{(item) => (
					<TranscriptItem
						key={item.key}
						item={item}
						header={header}
						width={width}
					/>
				)}
			</Static>
			<Stack width={width} paddingX={2} marginTop={1} gap={1}>
				{approval ? (
					<Approval
						call={approval.call}
						selected={selected}
						width={width - 4}
						height={height}
					/>
				) : (
					state.startedAt !== null && (
						<Working
							running={state.running}
							startedAt={state.startedAt}
							writing={state.writing}
							width={width - 4}
						/>
					)
				)}
				{picker && !approval && (
					<ModelPicker
						models={picker.all}
						current={picker.current}
						selected={selected}
						width={width - 4}
					/>
				)}
				{!approval && !picker && (
					<Composer
						draft={draft}
						commands={commands}
						selected={selected}
						width={width - 4}
					/>
				)}
				<Footer left={label} right={hint} />
			</Stack>
		</>
	);
}
