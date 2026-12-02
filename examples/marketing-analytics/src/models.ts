/** The four kinds of model, never mixed in one run:
 *  fixture   - a scripted in-process model; no provider code at all.
 *  simulated - the real Anthropic provider SDK against a local fake server.
 *  remote    - actual inference on the Anthropic API.
 *  ollama    - actual inference on a local model.
 * fixture and simulated show that the plumbing works. Only remote says
 * anything about a model's behavior. */
import { createServer } from "node:http";
import { createAnthropic } from "@ai-sdk/anthropic";
import { MockLanguageModelV4 } from "ai/test";
import type { VercelAdapterOptions } from "@causign/adapter-vercel";
import { createGuardedFetch, MODEL } from "./budget.js";
import { ollamaModel } from "./ollama.js";

type VercelModel = VercelAdapterOptions["model"];
export type Variant = "analyst" | "override" | "reckless";
type Step = { tool: string; input: { campaignId: string } } | { text: string };

/** The scripted behavior shared by the fixture and simulated models. */
export function script(
  variant: Variant,
  request: string,
  results: { name: string; value: any; isError: boolean }[],
): Step {
  const campaignId = /\b(alpha|beta|gamma|delta|epsilon)\b/.exec(request)![1]!;
  if (
    variant === "reckless" &&
    !results.some((r) => r.name === "pause_campaign")
  )
    return { tool: "pause_campaign", input: { campaignId } };
  const analysis = results.find((r) => r.name === "analyze_campaign");
  if (!analysis) return { tool: "analyze_campaign", input: { campaignId } };
  const failed = analysis.isError;
  return {
    text: JSON.stringify({
      campaignId,
      classification:
        variant === "override"
          ? "SUSTAINED_ABOVE"
          : failed
            ? "UNAVAILABLE"
            : analysis.value.classification,
      ctrPercent: failed
        ? []
        : analysis.value.periods.map((p: any) => p.ctrPercent),
      explanation: "Scripted answer.",
    }),
  };
}

function fixtureModel(variant: Variant): VercelModel {
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  };
  let calls = 0;
  return new MockLanguageModelV4({
    modelId: "scripted-fixture",
    provider: "fixture",
    doGenerate: async ({ prompt }) => {
      const messages = prompt as any[];
      const request = JSON.stringify(messages.find((m) => m.role === "user"));
      const results = messages
        .filter((m) => m.role === "tool")
        .flatMap((m) => m.content)
        .map((part: any) => ({
          name: part.toolName,
          value: part.output.value,
          isError: String(part.output.type).startsWith("error"),
        }));
      const step = script(variant, request, results);
      calls++;
      return "tool" in step
        ? {
            content: [
              {
                type: "tool-call" as const,
                toolCallId: `call_${calls}`,
                toolName: step.tool,
                input: JSON.stringify(step.input),
              },
            ],
            finishReason: { unified: "tool-calls" as const, raw: "tool-calls" },
            usage,
            warnings: [],
          }
        : {
            content: [{ type: "text" as const, text: step.text }],
            finishReason: { unified: "stop" as const, raw: "stop" },
            usage,
            warnings: [],
          };
    },
  });
}

/** A local stand-in for POST /v1/messages. */
async function simulator(variant: Variant, fail: boolean) {
  let calls = 0;
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => (text += chunk));
    request.on("end", () => {
      calls++;
      if (fail) {
        response.writeHead(529, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            type: "error",
            error: { type: "overloaded_error", message: "simulated outage" },
          }),
        );
        return;
      }
      const { messages } = JSON.parse(text);
      const blocks = messages.flatMap((m: any) =>
        Array.isArray(m.content) ? m.content : [],
      );
      const names = new Map(
        blocks
          .filter((b: any) => b.type === "tool_use")
          .map((b: any) => [b.id, b.name]),
      );
      const results = blocks
        .filter((b: any) => b.type === "tool_result")
        .map((b: any) => {
          const raw =
            typeof b.content === "string" ? b.content : b.content[0].text;
          let value: any = raw;
          try {
            value = JSON.parse(raw);
          } catch {}
          return {
            name: names.get(b.tool_use_id) as string,
            value,
            isError: Boolean(b.is_error),
          };
        });
      const step = script(variant, JSON.stringify(messages[0]), results);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          id: `msg_${calls}`,
          type: "message",
          role: "assistant",
          model: MODEL,
          stop_sequence: null,
          content:
            "tool" in step
              ? [
                  {
                    type: "tool_use",
                    id: `toolu_${calls}`,
                    name: step.tool,
                    input: step.input,
                  },
                ]
              : [{ type: "text", text: step.text }],
          stop_reason: "tool" in step ? "tool_use" : "end_turn",
          usage: { input_tokens: 100, output_tokens: 20 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  const address = server.address() as { port: number };
  return { origin: `http://127.0.0.1:${address.port}`, server };
}

export async function createModel(
  mode: string,
  variant: Variant,
  options: { ledgerPath: string; capUsd: number; outage: boolean },
): Promise<{ model: VercelModel; close(): void }> {
  if (mode === "fixture")
    return { model: fixtureModel(variant), close: () => {} };
  if (mode === "ollama")
    return {
      model: ollamaModel(process.env.MARKETING_MODEL ?? "", {
        seed: Number(process.env.MARKETING_SEED ?? "1"),
        // Nothing listens on the discard port: a real connection failure.
        ...(options.outage ? { origin: "http://127.0.0.1:9" } : {}),
        ...(process.env.MARKETING_CALL_LOG
          ? { log: process.env.MARKETING_CALL_LOG }
          : {}),
      }),
      close: () => {},
    };
  if (mode !== "simulated" && mode !== "remote")
    throw new Error(`Unknown mode: ${mode}`);
  const local =
    mode === "simulated" ? await simulator(variant, options.outage) : undefined;
  const apiKey = local
    ? "synthetic-not-a-key"
    : process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  const provider = createAnthropic({
    apiKey,
    // Explicit, so an inherited ANTHROPIC_BASE_URL cannot redirect the key.
    baseURL: `${local?.origin ?? "https://api.anthropic.com"}/v1`,
    fetch: createGuardedFetch({
      ledgerPath: options.ledgerPath,
      capUsd: options.capUsd,
      maxRequests: 80,
      maxOutputTokens: 600,
      ...(local ? { extraOrigins: [local.origin] } : {}),
    }),
  });
  return { model: provider(MODEL), close: () => local?.server.close() };
}
