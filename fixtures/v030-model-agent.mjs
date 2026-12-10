// An AI SDK application with a SIMULATED provider. Every real provider call is
// written to the effects file, so that a replay can prove it made none.
// usage: node v030-model-agent.mjs <mode> <provider log>
import http from "node:http";
import https from "node:https";
import { appendFileSync } from "node:fs";
import {
  APICallError,
  generateObject,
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
// What the AI SDK throws when the provider cannot be reached.
const unreachable = () =>
  new APICallError({
    message: "Cannot connect to API: fetch failed",
    url: "https://provider.invalid/v1",
    requestBodyValues: {},
    cause: new TypeError("fetch failed", {
      cause: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
    }),
  });
const live = (item) => {
  appendFileSync(log, "provider called\n");
  if (mode === "unreachable") throw unreachable();
  if (mode === "quota")
    throw new APICallError({
      message: "too many requests",
      url: "https://provider.invalid/v1",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: '{"error":"insufficient_quota"}',
      responseHeaders: { "retry-after": "7", "set-cookie": "session=1" },
      isRetryable: false,
    });
  if (mode === "big") return { type: "text", text: "x".repeat(230000) };
  if (mode === "retry" && !failures++) throw apiError(503);
  if (mode === "mixed") throw apiError(failures++ ? 503 : 401);
  if (["outage", "fallback", "rethrowInfra"].includes(mode))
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
    execute: async ({ id }) => {
      // A tool may use the network; mock it if it has effects.
      if (mode === "toolFetch") await (await fetch("data:,ok")).text();
      // A closed local port: nothing is reachable, but the attempt is made.
      if (mode === "toolNetwork")
        await fetch("http://127.0.0.1:45999").catch(() => {});
      if (mode === "capturedFetch")
        await earlyFetch("http://127.0.0.1:45999").catch(() => {});
      // Transports that are not the global fetch, plain and over TLS.
      for (const [name, client] of [
        ["nodeHttp", http],
        ["nodeHttps", https],
      ])
        if (mode === name)
          await new Promise((resolve) => {
            client
              .get(`${name.slice(4).toLowerCase()}://127.0.0.1:45999`, resolve)
              .on("error", resolve);
          });
      const sub = another(true);
      if (mode === "objectInTool")
        await generateObject({
          model: sub,
          output: "no-schema",
          prompt: "x",
          maxRetries: 0,
        }).catch(() => {});
      if (mode === "noTelemetryInTool")
        await generateText({
          model: sub,
          prompt: "x",
          maxRetries: 0,
          telemetry: { isEnabled: false },
        }).catch(() => {});
      return `record ${id}`;
    },
  },
};
const original = model;
/** Taken before any replay starts, as a client built at import time does. */
const earlyFetch = globalThis.fetch;
/** Nothing listens there; a replay must not even get this far. */
const refused = (error) => {
  if (!(error instanceof TypeError)) throw error;
};
/** Another model object, as an application builds for a side task. */
const another = (transport) =>
  new MockLanguageModelV4({
    doGenerate: async () => {
      if (transport) await fetch("http://127.0.0.1:45999").catch(refused);
      appendFileSync(log, "provider called\n");
      return {
        content: [{ type: "text", text: "summary" }],
        finishReason: finishReason("stop"),
        usage,
        warnings: [],
      };
    },
  });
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
      if (mode === "secondModel" || mode === "secondModelNoFetch") {
        const first = await generateText({ ...options, onStepEnd });
        await generateText({
          model: another(mode === "secondModel"),
          prompt: "summarize",
          maxRetries: 0,
        }).catch(() => {});
        return { reply: first.text };
      }
      if (mode === "appFetch") {
        await fetch("http://127.0.0.1:45999").catch(() => {});
        return {
          reply: (await generateText({ ...options, onStepEnd })).text,
        };
      }
      if (mode === "late") {
        const first = await generateText({ ...options, onStepEnd });
        setImmediate(() => {
          generateText({ ...options, model: original }).catch(() => {});
        });
        return { reply: first.text };
      }
      if (mode === "big") {
        for (let call = 0; call < 5; call++) {
          // A real model takes longer than the runner needs to read.
          await new Promise((ok) => {
            setTimeout(ok, 100);
          });
          await generateText(options);
        }
        return { reply: "big" };
      }
      if (mode === "quota")
        return generateText(options).then(
          () => ({ reply: "ok" }),
          (error) => ({
            reply: error.responseBody?.includes("insufficient_quota")
              ? `quota ${error.responseHeaders?.["retry-after"]}`
              : "limited",
          }),
        );
      if (mode === "unreachable")
        return generateText(options).then(
          () => ({ reply: "ok" }),
          () => ({ reply: "cached" }),
        );
      if (mode === "rethrowInfra")
        return generateText(options).catch((error) => {
          throw sdk.providerFailure(error);
        });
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
