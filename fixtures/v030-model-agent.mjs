// An AI SDK application with a SIMULATED provider. Every real provider call is
// written to the effects file, so that a replay can prove it made none.
// usage: node v030-model-agent.mjs <mode> <provider log>
import { appendFileSync } from "node:fs";
import {
  APICallError,
  generateText,
  isStepCount,
  jsonSchema,
  streamText,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import * as sdk from "../packages/sdk/dist/index.js";
import * as vercel from "../packages/adapter-vercel/dist/index.js";

const [mode, log] = process.argv.slice(2);
const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const finishReason = (unified) => ({ unified, raw: unified });
const call = {
  type: "tool-call",
  toolCallId: "call-1",
  toolName: "lookup",
  input: '{"id":1}',
};
const secretText = "synthetic-reply-secret-4242";
const answer = {
  type: "text",
  text: mode === "secret" ? secretText : "the record",
};
let failures = 0;
const apiError = (statusCode) =>
  new APICallError({
    message: `status ${statusCode}`,
    url: "https://provider.invalid/v1",
    requestBodyValues: {},
    statusCode,
    isRetryable: false,
  });
const live = (item) => {
  appendFileSync(log, "provider called\n");
  if (mode === "retry" && !failures++) throw apiError(503);
  if (mode === "mixed") throw apiError(failures++ ? 503 : 401);
  if (mode === "outage" || mode === "fallback")
    throw new APICallError({
      message: "overloaded",
      url: "https://provider.invalid/v1",
      requestBodyValues: {},
      statusCode: 503,
      isRetryable: false,
    });
  return item;
};
let step = 0;
const script = [call, answer];
const model = new MockLanguageModelV4({
  doGenerate: async () => {
    const part = live(script[step++]);
    return {
      content: [part],
      finishReason: finishReason(part === call ? "tool-calls" : "stop"),
      usage,
      warnings: [],
      response: { id: "r", modelId: "m", timestamp: new Date(0) },
    };
  },
  doStream: async () => {
    const part = live(script[step++]);
    // Starts to answer, then fails.
    if (mode === "streamFails")
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "text-start", id: "t" });
            controller.enqueue({
              type: "text-delta",
              id: "t",
              delta: "partial",
            });
            controller.enqueue({ type: "error", error: apiError(503) });
            controller.close();
          },
        }),
      };
    const chunks =
      part === call
        ? [call]
        : [
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: "the " },
            { type: "text-delta", id: "t", delta: "record" },
            { type: "text-end", id: "t" },
          ];
    chunks.push({
      type: "finish",
      finishReason: finishReason(part === call ? "tool-calls" : "stop"),
      usage,
    });
    return {
      stream: new ReadableStream({
        start(controller) {
          chunks.forEach((chunk) => controller.enqueue(chunk));
          controller.close();
        },
      }),
    };
  },
});
const tools = {
  lookup: {
    inputSchema: jsonSchema({
      type: "object",
      properties: { id: { type: "number" } },
    }),
    execute: async ({ id }) => `record ${id}`,
  },
};
const original = model;
await sdk.serveAgent(
  vercel.createVercelHandler(
    { model, tools },
    async ({ input, model, tools, signal, onStepEnd }) => {
      const options = {
        model,
        tools,
        prompt: mode === "changed" ? "another question" : input.question,
        abortSignal: signal,
        stopWhen: isStepCount(mode === "stopsEarly" ? 1 : 3),
        maxRetries: 0,
      };
      if (mode === "mixed") {
        for (let call = 0; call < 2; call++)
          await generateText(options).catch(() => {});
        return { reply: "cached" };
      }
      if (mode === "retry") {
        await generateText(options).catch(() => {});
        const second = await generateText({ ...options, onStepEnd });
        return { reply: second.text };
      }
      if (mode === "rawSecond") {
        const first = await generateText({ ...options, onStepEnd });
        // Bypasses the instrumented model.
        await generateText({ ...options, model: original });
        return { reply: first.text };
      }
      if (mode === "streamFails") {
        let reply = "";
        try {
          const result = streamText({ ...options, onError: () => {} });
          for await (const delta of result.textStream) reply += delta;
        } catch {
          // The application answers with what it has.
        }
        return { reply: reply || "cached" };
      }
      if (mode === "stream") {
        const result = streamText({ ...options, onStepEnd, onError: () => {} });
        return { reply: await result.text };
      }
      if (mode === "fallback")
        return generateText({ ...options, onStepEnd }).then(
          (result) => ({ reply: result.text }),
          () => ({ reply: "cached" }),
        );
      const result = await generateText({ ...options, onStepEnd });
      if (mode === "extraCall") await generateText(options);
      return { reply: result.text };
    },
  ),
  vercel.vercelBridgeOptions,
);
