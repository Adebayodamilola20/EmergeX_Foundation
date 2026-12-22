/** Talks to Ollama's own API, which allows a fixed context size. */

export interface ChatMessage {
	role: "system" | "user" | "assistant" | "tool";
	content: string;
}

export interface ChatRequest {
	model: string;
	messages: ChatMessage[];
	/** JSON schema the reply has to follow. */
	format: object;
	maxTokens: number;
	signal?: AbortSignal;
}

export interface ChatChunk {
	text: string;
	/** Set on the last chunk. "length" means the reply was cut off. */
	doneReason?: string;
}

/** Bigger contexts don't fit beside a 14B model in 16 GB of memory. */
export const CONTEXT_TOKENS = 8192;
const KEEP_ALIVE = "30m";

export class OllamaError extends Error {}

export function ollamaUrl(): string {
	const host = process.env.OLLAMA_HOST?.trim();
	if (!host) return "http://127.0.0.1:11434";
	const url = /^https?:\/\//.test(host) ? host : `http://${host}`;
	const withPort = /:\d+\/?$/.test(url) ? url : `${url}:11434`;
	// 0.0.0.0 is an address to listen on, not one to connect to.
	return withPort.replace("//0.0.0.0", "//127.0.0.1").replace(/\/$/, "");
}

async function request(url: string, init?: RequestInit): Promise<Response> {
	let res: Response;
	try {
		// A slow model can take minutes to start replying, so no time limit.
		res = await fetch(url, { ...init, timeout: false } as RequestInit);
	} catch (err) {
		if (init?.signal?.aborted) throw err;
		throw new OllamaError(
			"Can't reach Ollama. Open the Ollama app or run `ollama serve`, then try again.",
		);
	}
	if (res.ok) return res;
	const body = await res.text();
	let message = body;
	try {
		message = JSON.parse(body).error ?? body;
	} catch {}
	throw new OllamaError(`Ollama said: ${message || res.statusText}`);
}

/** Chat models, most recently installed first. */
export async function listModels(base: string): Promise<string[]> {
	const res = await request(`${base}/api/tags`);
	const { models = [] } = (await res.json()) as {
		models?: { name: string; modified_at?: string; capabilities?: string[] }[];
	};
	return models
		.filter((m) =>
			m.capabilities
				? m.capabilities.includes("completion")
				: !/embed/i.test(m.name),
		)
		.sort(
			(a, b) =>
				Date.parse(b.modified_at ?? "") - Date.parse(a.modified_at ?? "") || 0,
		)
		.map((m) => m.name);
}

export async function* streamChat(
	base: string,
	req: ChatRequest,
): AsyncGenerator<ChatChunk> {
	const res = await request(`${base}/api/chat`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		signal: req.signal,
		body: JSON.stringify({
			model: req.model,
			messages: req.messages,
			format: req.format,
			stream: true,
			keep_alive: KEEP_ALIVE,
			options: {
				num_ctx: CONTEXT_TOKENS,
				num_predict: req.maxTokens,
				temperature: 0.2,
			},
		}),
	});
	if (!res.body) throw new OllamaError("Ollama sent an empty reply.");
	const decoder = new TextDecoder();
	let buffer = "";
	for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
		buffer += decoder.decode(bytes, { stream: true });
		const lines = buffer.split("\n");
		buffer = lines.pop() ?? "";
		for (const line of lines) {
			if (!line.trim()) continue;
			const data = JSON.parse(line);
			if (data.error) throw new OllamaError(`Ollama said: ${data.error}`);
			yield {
				text: data.message?.content ?? "",
				doneReason: data.done ? (data.done_reason ?? "stop") : undefined,
			};
		}
	}
}
