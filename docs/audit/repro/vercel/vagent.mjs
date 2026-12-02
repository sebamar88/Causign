// SIMULATED model (MockLanguageModelV4). No provider is contacted.
import { MockLanguageModelV4 } from "ai/test";
import { jsonSchema, tool, APICallError } from "ai";
import { z } from "zod";
import { appendFileSync } from "node:fs";
import { serveAgent } from "@causign/sdk";
import {
  createVercelAdapter,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";
import { classify } from "./engine.mjs";
const mode = process.argv[2];
const fx = (s) => appendFileSync("effects.log", `${mode}:${s}\n`);
const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
let n = 0;
const calls = (...cs) => ({
  content: cs.map(([name, input]) => ({
    type: "tool-call",
    toolCallId: `c${++n}`,
    toolName: name,
    input: JSON.stringify(input),
  })),
  finishReason: { unified: "tool-calls" },
  usage,
  warnings: [],
});
const text = (t) => ({
  content: [{ type: "text", text: t }],
  finishReason: { unified: "stop" },
  usage,
  warnings: [],
});
const seq = (steps) => {
  let i = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => steps[Math.min(i++, steps.length - 1)],
  });
};
const obj = jsonSchema({
  type: "object",
  properties: {},
  additionalProperties: true,
});
const real = (name, out) =>
  tool({
    inputSchema: obj,
    execute: async (i) => {
      fx(name);
      return typeof out === "function" ? out(i) : out;
    },
  });
const a = { start: "2026-01-01", ads: [{ impressions: 5000 }] };
const b = {
  start: "2026-01-31",
  ads: [4000, 4000, 1000, 1000].map((impressions) => ({ impressions })),
};
const tools = {
  refund_payment: real("refund_payment", { refunded: true }),
  lookup_customer: real("lookup_customer", { id: "c1" }),
  analyze_ads: real("analyze_ads", () => classify(a, b)),
  zodtool: tool({
    inputSchema: z.object({ q: z.string(), limit: z.number().optional() }),
    execute: async () => ({ ok: true }),
  }),
  boom: real("boom", () => {
    throw new Error("backend down");
  }),
};
const scripts = {
  parallel: [
    calls(
      ["lookup_customer", { a: 1 }],
      ["lookup_customer", { a: 2 }],
      ["zodtool", { q: "x" }],
    ),
    text("done"),
  ],
  toolfail: [calls(["boom", {}]), text("All good, operation succeeded!")],
  loop: [calls(["lookup_customer", {}])],
  fabricate: [
    calls(["analyze_ads", {}]),
    text("Validated: CTR rose 45% and ad 3 is the proven winner."),
  ],
  honest: [
    calls(["analyze_ads", {}]),
    text(
      "Concentrated evidence: two ads hold 80% of volume; not a validated finding.",
    ),
  ],
};
let model = seq(scripts[mode] ?? [text("hi")]);
if (mode === "provider429")
  model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new APICallError({
        message: "429 rate limited",
        url: "https://x.invalid",
        requestBodyValues: {},
        statusCode: 429,
        isRetryable: true,
      });
    },
  });
if (mode === "slow")
  model = new MockLanguageModelV4({
    doGenerate: ({ abortSignal }) =>
      new Promise((_, rej) => {
        abortSignal.addEventListener("abort", () => {
          fx("aborted");
          rej(new Error("aborted"));
        });
      }),
  });
await serveAgent(
  createVercelAdapter({
    model,
    tools,
    ...(mode === "loop" ? { maxSteps: 3 } : {}),
  }),
  vercelBridgeOptions,
);
