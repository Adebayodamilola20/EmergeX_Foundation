import { describe, expect, test } from "bun:test";
import { matchCommands } from "../commands";
import * as edit from "../editor";
import {
	describeTool,
	diffOf,
	parseBlocks,
	parseSpans,
	wrapSpans,
} from "../format";
import { createPreviewEngine } from "../preview-engine";
import { initialState, reduce } from "../transcript";

const at = (text: string, cursor = text.length) => ({ text, cursor });

describe("editor", () => {
	test("inserts and deletes at the cursor", () => {
		expect(edit.insert(at("helo", 3), "l")).toEqual(at("hello", 4));
		expect(edit.deleteTo(at("hello", 2), edit.left)).toEqual(at("hllo", 1));
		expect(edit.deleteTo(at("", 0), edit.left)).toEqual(at("", 0));
	});

	test("treats an emoji as one character", () => {
		expect(edit.deleteTo(at("a👩‍💻"), edit.left)).toEqual(at("a"));
	});

	test("deletes a word", () => {
		expect(edit.deleteTo(at("fix the test"), edit.wordLeft)).toEqual(
			at("fix the "),
		);
	});

	test("moves between lines and stops at the edges", () => {
		expect(edit.vertical(at("abcd\nef", 7), -1)?.cursor).toBe(2);
		expect(edit.vertical(at("abcd\nef", 4), 1)?.cursor).toBe(7);
		expect(edit.vertical(at("one line"), -1)).toBeNull();
		expect(edit.vertical(at("one line"), 1)).toBeNull();
	});

	test("a pasted newline is text, a typed return sends", () => {
		expect(edit.readChunk("\x1b[200~a\rb\r\x1b[201~", false)).toEqual({
			text: "a\nb\n",
			submit: false,
			pasting: false,
		});
		expect(edit.readChunk("[200~", false)).toEqual({
			text: "",
			submit: false,
			pasting: true,
		});
		expect(edit.readChunk("a\r", true)).toEqual({
			text: "a\n",
			submit: false,
			pasting: true,
		});
		expect(edit.readChunk("hello\r", false)).toEqual({
			text: "hello",
			submit: true,
			pasting: false,
		});
	});
});

describe("layout", () => {
	test("breaks at spaces and keeps every character", () => {
		const rows = edit.layout(at("one two three"), 8);
		expect(rows.map((r) => r.text)).toEqual(["one two ", "three"]);
		expect(rows.map((r) => r.cursor)).toEqual([null, 5]);
	});

	test("breaks a word that can't fit, and keeps blank lines", () => {
		expect(edit.layout(at("abcdef", 0), 4).map((r) => r.text)).toEqual([
			"abcd",
			"ef",
		]);
		expect(edit.layout(at("a\n\nb"), 9).map((r) => r.text)).toEqual([
			"a",
			"",
			"b",
		]);
	});

	test("a huge single line stays within the window, with the cursor in view", () => {
		const rows = edit.windowRows(edit.layout(at("word ".repeat(600)), 73), 8);
		expect(rows).toHaveLength(8);
		expect(rows.at(-1)?.cursor).not.toBeNull();
	});
});

describe("transcript", () => {
	const call = { id: "1", name: "read_file", args: { path: "a.ts" } };

	test("a tool is only committed once it ends", () => {
		let s = reduce(initialState(), { type: "send", text: "hi", at: 1 });
		s = reduce(s, { type: "tool-start", call });
		expect(s.items.map((i) => i.kind)).toEqual(["header", "user"]);
		s = reduce(s, { type: "tool-end", result: { id: "1", ok: false } });
		expect(s.items.at(-1)).toMatchObject({ kind: "tool", status: "failed" });
		expect(s.running).toEqual([]);
	});

	test("stopping keeps a record of the running tool", () => {
		let s = reduce(initialState(), { type: "send", text: "hi", at: 1 });
		s = reduce(reduce(s, { type: "tool-start", call }), { type: "stop" });
		expect(s.items.slice(-2)).toMatchObject([
			{ kind: "tool", status: "stopped" },
			{ kind: "notice", text: "Stopped." },
		]);
		expect(s.startedAt).toBeNull();
	});

	test("clearing starts over with new keys", () => {
		const s = reduce(initialState(["note"]), { type: "clear" });
		expect(s.items).toEqual([{ kind: "header", key: "1-0" }]);
	});
});

describe("format", () => {
	test("describes known and unknown tools", () => {
		expect(
			describeTool({ id: "", name: "run_command", args: { command: "ls" } }),
		).toEqual({
			verb: "Run",
			target: "ls",
		});
		expect(describeTool({ id: "", name: "git_status", args: {} }).verb).toBe(
			"Git status",
		);
	});

	test("builds a diff from an edit", () => {
		const args = { oldText: "a\nb", newText: "c" };
		expect(
			diffOf({ id: "", name: "edit_file", args }).map((l) => l.sign + l.text),
		).toEqual(["-a", "-b", "+c"]);
	});

	test("leaves markdown inside code alone", () => {
		expect(parseBlocks("# T\n```\n# not a heading\n```")).toEqual([
			{ kind: "heading", text: "T" },
			{ kind: "code", text: "# not a heading" },
		]);
		expect(parseSpans("a **b** `c`").map((s) => s.style)).toEqual([
			"plain",
			"bold",
			"plain",
			"code",
		]);
	});
});

test("wrapped lines never start with a space, and styled words stay whole", () => {
	const wrap = (text: string, width: number) =>
		wrapSpans(parseSpans(text), width).map((l) =>
			l.map((s) => s.text).join(""),
		);
	expect(wrap("nothing on disk", 7)).toEqual(["nothing", "on disk"]);
	expect(wrap("see `a.ts`, now", 9)).toEqual(["see a.ts,", "now"]);
	expect(wrap("  indented", 20)).toEqual(["  indented"]);
});

test("commands filter as you type and ignore normal text", () => {
	expect(matchCommands("/").length).toBeGreaterThan(1);
	expect(matchCommands("/cl").map((c) => c.name)).toEqual(["clear"]);
	expect(matchCommands("fix /clear")).toEqual([]);
	expect(matchCommands("/clear now")).toEqual([]);
});

describe("preview engine", () => {
	async function run(answer: "yes" | "no") {
		const tools: string[] = [];
		await createPreviewEngine(0).send(
			"x",
			{
				onText() {},
				onTextProgress() {},
				onNotice() {},
				onToolDenied() {},
				onToolStart: (c) => tools.push(c.name),
				onToolEnd() {},
				askApproval: async () => answer,
			},
			new AbortController().signal,
		);
		return tools;
	}

	test("respects the approval answer", async () => {
		expect(await run("no")).toEqual(["read_file"]);
		expect(await run("yes")).toEqual(["read_file", "edit_file", "run_command"]);
	});
});
