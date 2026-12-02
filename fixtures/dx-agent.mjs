// An application that keeps its own AI SDK calls. SIMULATED model.
// usage: node dx-agent.mjs <mode>
import {
  APICallError,
  generateText,
  isStepCount,
  jsonSchema,
  Output,
  streamText,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import * as sdk from "../packages/sdk/dist/index.js";
import * as vercel from "../packages/adapter-vercel/dist/index.js";

const mode = process.argv[2];
const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const finish = (unified) => ({ unified, raw: unified });
const call = (input) => ({
  type: "tool-call",
  toolCallId: `call-${input.length}`,
  toolName: "lookup",
  input,
});
const reply = (part) => ({
  content: [part],
  finishReason: finish(part.type === "text" ? "stop" : "tool-calls"),
  usage,
  warnings: [],
});
const stream = (part, ...extra) => {
  const chunks =
    part.type === "text"
      ? [
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: part.text },
          { type: "text-end", id: "t" },
        ]
      : [part];
  chunks.push(...extra);
  if (!extra.length)
    chunks.push({
      type: "finish",
      finishReason: finish(part.type === "text" ? "stop" : "tool-calls"),
      usage,
    });
  return {
    stream: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
  };
};
const text = (value) => ({ type: "text", text: value });
const outage = () =>
  new APICallError({
    message: "overloaded",
    url: "https://provider.invalid/v1",
    requestBodyValues: {},
    statusCode: 503,
    responseHeaders: { "retry-after-ms": "1" },
    isRetryable: true,
  });

const temperatures = [];
function model(...script) {
  let step = 0;
  const next = async (options) => {
    temperatures.push(options.temperature);
    const item = script[Math.min(step++, script.length - 1)];
    if (item instanceof Error) throw item;
    return item;
  };
  return new MockLanguageModelV4({ doGenerate: next, doStream: next });
}
const tools = {
  lookup: {
    inputSchema: jsonSchema(
      {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      {
        validate: (value) =>
          typeof value?.id === "number"
            ? { success: true, value }
            : { success: false, error: new Error("id must be a number") },
      },
    ),
    execute: async ({ id }) => `record ${id}`,
  },
};
const good = call('{"id":1}'),
  bad = call('{"id":"one"}');

const generate = async ({ input, model, tools, signal, onStepEnd }) => {
  const result = await generateText({
    model,
    tools,
    prompt: input.question,
    temperature: 0.25,
    abortSignal: signal,
    stopWhen: isStepCount(3),
    maxRetries: 1,
    onStepEnd,
    output: Output.object({
      schema: jsonSchema({
        type: "object",
        properties: { answer: { type: "string" } },
      }),
    }),
  });
  return { ...result.output, temperature: temperatures[0] };
};
const streaming = async ({ input, model, tools, signal, onStepEnd }) => {
  const result = streamText({
    model,
    tools,
    prompt: input.question,
    abortSignal: signal,
    stopWhen: isStepCount(3),
    maxRetries: 0,
    onStepEnd,
    onError: () => {},
  });
  let answer = "";
  for await (const delta of result.textStream) answer += delta;
  return { answer };
};

const answer = text('{"answer":"found"}');
// Mistakes: calling the original tools, or adding one of your own.
const originals = async ({ input, model, signal, onStepEnd }) =>
  generate({ input, model, tools, signal, onStepEnd });
const extraTool = async (app) =>
  generate({
    ...app,
    tools: { ...app.tools, other: { ...tools.lookup } },
  });
const cases = {
  originals: [[reply(good), reply(answer)], originals],
  extraTool: [
    [reply({ ...good, toolName: "other" }), reply(answer)],
    extraTool,
  ],
  noOptions: [[reply(answer)], generate],
  generate: [[reply(good), reply(answer)], generate],
  retried: [[outage(), reply(answer)], generate],
  swallowed: [
    [outage()],
    async (app) => generate(app).catch(() => ({ answer: "sorry" })),
  ],
  appBug: [
    [reply(answer)],
    async (app) => {
      await generate(app);
      throw new Error("formatting failed");
    },
  ],
  stream: [[stream(good), stream(text("found"))], streaming],
  streamInvalid: [[stream(bad), stream(text("found"))], streaming],
  streamOutage: [[outage()], streaming],
  streamBreaks: [
    [stream(text("fou"), { type: "error", error: outage() })],
    streaming,
  ],
  unconsumed: [
    [stream(text("found"))],
    async ({ model }) => {
      streamText({ model, prompt: "q", onError: () => {} });
      return { answer: "early" };
    },
  ],
  bypassed: [[reply(answer)], async () => ({ answer: "never asked" })],
};
const [script, run] = cases[mode];
await sdk.serveAgent(
  vercel.createVercelHandler({ model: model(...script), tools }, run),
  mode === "noOptions" ? {} : vercel.vercelBridgeOptions,
);
