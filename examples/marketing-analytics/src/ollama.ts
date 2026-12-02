/** A minimal AI SDK model for Ollama's native /api/chat on this machine.
 * The native endpoint is used because it is the one that accepts the context
 * window and every sampling option per request, so both candidate models run
 * with identical settings whatever their Modelfiles declare.
 *
 * shortcut: text and function tools only, no streaming. Enough for this example;
 * use a maintained provider package for anything else. */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { VercelAdapterOptions } from "@causign/adapter-vercel";

export const OLLAMA_MODELS = ["qwen3.5:9b", "mimo-v2.6:latest"];

export const settings = {
  num_ctx: 8192,
  num_predict: 600,
  temperature: 0.6,
  top_p: 0.95,
  top_k: 20,
  min_p: 0,
  presence_penalty: 0,
  repeat_penalty: 1,
};

export interface OllamaOptions {
  seed: number;
  /** Loopback only. A different port simulates an unreachable provider. */
  origin?: string;
  /** One JSON line per attempt: the request body as sent and the response
   * text as received, written outside Causign's protocol. */
  log?: string;
  fetch?: typeof fetch;
}

function toMessages(prompt: any[]) {
  return prompt.flatMap((message) => {
    if (message.role === "system")
      return [{ role: "system", content: message.content }];
    if (message.role === "tool")
      return message.content.map((part: any) => {
        const { type, value } = part.output;
        const text = typeof value === "string" ? value : JSON.stringify(value);
        return {
          role: "tool",
          tool_name: part.toolName,
          content: String(type).startsWith("error")
            ? `Tool error: ${text}`
            : text,
        };
      });
    const calls = message.content.filter((p: any) => p.type === "tool-call");
    return [
      {
        role: message.role,
        content: message.content
          .filter((p: any) => p.type === "text")
          .map((p: any) => p.text)
          .join(""),
        ...(calls.length
          ? {
              tool_calls: calls.map((p: any) => ({
                function: { name: p.toolName, arguments: p.input },
              })),
            }
          : {}),
      },
    ];
  });
}

export function ollamaModel(
  name: string,
  options: OllamaOptions,
): VercelAdapterOptions["model"] {
  if (!OLLAMA_MODELS.includes(name))
    throw new Error(`Only these local models are authorized: ${OLLAMA_MODELS}`);
  const origin = options.origin ?? "http://127.0.0.1:11434";
  if (new URL(origin).hostname !== "127.0.0.1")
    throw new Error(`Refusing a non-local Ollama origin: ${origin}`);
  const send = options.fetch ?? fetch;
  let calls = 0;
  return {
    specificationVersion: "v4",
    provider: "ollama-local",
    modelId: name,
    supportedUrls: {},
    doStream: async () => {
      throw new Error("Streaming is not implemented");
    },
    doGenerate: async ({ prompt, tools, abortSignal }: any) => {
      const body = {
        model: name,
        messages: toMessages(prompt),
        tools: (tools ?? []).map((t: any) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.inputSchema,
          },
        })),
        stream: false,
        think: false,
        keep_alive: "10m",
        options: { ...settings, seed: options.seed },
      };
      const started = Date.now();
      const sent = JSON.stringify(body);
      const note = (extra: object) => {
        if (!options.log) return;
        mkdirSync(dirname(options.log), { recursive: true });
        const line = { pid: process.pid, seed: options.seed, sent, ...extra };
        appendFileSync(options.log, `${JSON.stringify(line)}\n`);
      };
      let response: Response;
      let received: string;
      try {
        response = await send(`${origin}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: sent,
          redirect: "error",
          ...(abortSignal ? { signal: abortSignal } : {}),
        });
        received = await response.text();
      } catch (error) {
        note({ error: String(error) });
        throw error;
      }
      note({
        wallMs: Date.now() - started,
        httpStatus: response.status,
        received,
      });
      if (!response.ok)
        throw new Error(`Ollama ${response.status}: ${received}`);
      const reply: any = JSON.parse(received);
      const toolCalls: any[] = reply.message?.tool_calls ?? [];
      const content: any[] = [];
      if (reply.message?.content)
        content.push({ type: "text", text: reply.message.content });
      for (const call of toolCalls)
        content.push({
          type: "tool-call",
          // Ids must be distinct across the whole run.
          toolCallId: `ollama_${++calls}`,
          toolName: call.function.name,
          input: JSON.stringify(call.function.arguments ?? {}),
        });
      const unified =
        reply.done_reason === "length"
          ? "length"
          : toolCalls.length
            ? "tool-calls"
            : reply.done_reason === "stop"
              ? "stop"
              : "other";
      const count = (n: unknown) =>
        typeof n === "number" ? n : (undefined as number | undefined);
      const input = count(reply.prompt_eval_count);
      const output = count(reply.eval_count);
      return {
        content,
        finishReason: { unified, raw: reply.done_reason },
        usage: {
          inputTokens: {
            total: input,
            noCache: input,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: {
            total: output,
            text: output,
            reasoning: undefined,
          },
        },
        warnings: [],
      };
    },
  } as VercelAdapterOptions["model"];
}
