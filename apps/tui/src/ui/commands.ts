/** Slash commands. Only list ones that work. */

export interface Command {
	name: string;
	description: string;
}

export const COMMANDS: Command[] = [
	{ name: "help", description: "Show commands and keys" },
	{ name: "model", description: "Choose which model answers" },
	{ name: "clear", description: "Start a new conversation" },
	{ name: "exit", description: "Close emergex" },
];

/** Commands to offer for what's typed so far, or none if it isn't a command. */
export function matchCommands(text: string): Command[] {
	if (!/^\/\S*$/.test(text)) return [];
	return COMMANDS.filter((c) => c.name.startsWith(text.slice(1).toLowerCase()));
}

export const HELP = `**Commands**
${COMMANDS.map((c) => `- \`/${c.name}\` ${c.description}`).join("\n")}

**Keys**
- \`enter\` Send
- \`alt+enter\` or \`ctrl+j\` New line
- \`up\` and \`down\` Earlier messages
- \`esc\` Stop the current reply
- \`ctrl+c\` Clear what you've typed, or press twice to exit`;
