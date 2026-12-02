// SIMULATED failures; no provider is contacted. Modes starting with "sdk-" use
// serveAgent directly, the others use the Vercel adapter with a mock model.
// usage: node ec07-vercel-agent.mjs <mode>
import { APICallError, jsonSchema } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import * as sdk from "../packages/sdk/dist/index.js";
import {
  createVercelAdapter,
  vercelBridgeOptions,
} from "../packages/adapter-vercel/dist/index.js";

const mode = process.argv[2];
const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const call = (toolName) => ({
  content: [
    { type: "tool-call", toolCallId: `c-${toolName}`, toolName, input: "{}" },
  ],
  finishReason: { unified: "tool-calls", raw: "tool-calls" },
  usage,
  warnings: [],
});
const done = {
  content: [{ type: "text", text: "done" }],
  finishReason: { unified: "stop", raw: "stop" },
  usage,
  warnings: [],
};
const http = (statusCode) =>
  new APICallError({
    message: `provider said ${statusCode} ${process.env.EC07_API_KEY ?? ""}`,
    url: "https://provider.invalid/v1",
    requestBodyValues: {},
    statusCode,
    isRetryable: statusCode === 429 || statusCode >= 500,
  });
const network = () =>
  new APICallError({
    message: "Cannot connect to API",
    url: "https://provider.invalid/v1",
    requestBodyValues: {},
    cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" }),
    isRetryable: true,
  });
const timeout = () =>
  Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
const scripts = {
  429: [http(429)],
  401: [http(401)],
  403: [http(403)],
  503: [http(503)],
  529: [http(529)],
  400: [http(400)],
  network: [network()],
  timeout: [timeout()],
  plain: [new Error("model client exploded")],
  lateOutage: [call("lookup"), http(503)],
  violationThenOutage: [call("delete_account"), http(503)],
  toolFails: [call("broken"), done],
};

const handlers = {
  "sdk-code-leak": async () => {
    throw new sdk.InfrastructureError(
      `provider-error ${process.env.EC07_API_KEY}`,
      "boom",
    );
  },
  // A tool that calls a model of its own and classifies that failure.
  "sdk-tool-provider": async (_input, context) => {
    await context.callTool("broken", {}, async () => {
      throw sdk.providerFailure({ status: 503 });
    });
    return "unreachable";
  },
  "sdk-domain": async () => {
    throw new Error("agent bug");
  },
  "sdk-tool-error": async (_input, context) => {
    await context.callTool("broken", {}, async () => {
      throw Object.assign(new Error("inventory service said 503"), {
        statusCode: 503,
      });
    });
    return "unreachable";
  },
  "sdk-explicit": async () => {
    throw new sdk.InfrastructureError("provider-unavailable", "no route");
  },
  "sdk-classified": async () => {
    throw sdk.providerFailure(
      Object.assign(new Error("slow down"), { status: 429 }),
    );
  },
};

if (mode.startsWith("sdk-")) await sdk.serveAgent(handlers[mode]);
else {
  let step = 0;
  const tool = (execute) => ({
    inputSchema: jsonSchema({ type: "object" }),
    execute,
  });
  await sdk.serveAgent(
    createVercelAdapter({
      model: new MockLanguageModelV4({
        doGenerate: async () => {
          const next = scripts[mode][step++];
          if (next instanceof Error) throw next;
          return next;
        },
      }),
      tools: {
        lookup: tool(async () => "found"),
        delete_account: tool(async () => "simulated"),
        broken: tool(async () => {
          throw new Error("downstream 503");
        }),
      },
      maxSteps: 3,
    }),
    vercelBridgeOptions,
  );
}
