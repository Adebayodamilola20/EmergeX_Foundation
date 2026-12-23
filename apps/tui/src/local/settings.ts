import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** Remembers the model chosen with /model. */
const file = () => path.join(os.homedir(), ".emergex", "tui.json");

export function savedModel(): string | undefined {
	try {
		const { model } = JSON.parse(fs.readFileSync(file(), "utf8"));
		return typeof model === "string" ? model : undefined;
	} catch {
		return undefined;
	}
}

export function saveModel(model: string): void {
	try {
		fs.mkdirSync(path.dirname(file()), { recursive: true });
		fs.writeFileSync(file(), `${JSON.stringify({ model }, null, 2)}\n`);
	} catch {
		// Not being able to remember a choice shouldn't get in the way of it.
	}
}
