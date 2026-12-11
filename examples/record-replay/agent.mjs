import { generateText, isStepCount, jsonSchema } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { serveAgent } from "@causign/sdk";
import {
  createVercelHandler,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";

// "v2" stands for an edit to the prompt.
const system =
  process.argv[2] === "v2" ? "Answer in French." : "Answer in English.";

const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
// Stands for your provider model, so the example needs no credentials.
const model = new MockLanguageModelV4({
  doGenerate: async ({ prompt }) =>
    prompt.some((message) => message.role === "tool")
      ? {
          content: [{ type: "text", text: "Order 7 has shipped." }],
          finishReason: { unified: "stop", raw: "stop" },
          usage,
          warnings: [],
        }
      : {
          content: [
            {
              type: "tool-call",
              toolCallId: "call-1",
              toolName: "order.lookup",
              input: '{"id":7}',
            },
          ],
          finishReason: { unified: "tool-calls", raw: "tool-calls" },
          usage,
          warnings: [],
        },
});

const tools = {
  "order.lookup": {
    description: "Look an order up",
    inputSchema: jsonSchema({
      type: "object",
      properties: { id: { type: "number" } },
      required: ["id"],
      additionalProperties: false,
    }),
    execute: async ({ id }) => ({ id, status: "shipped" }),
  },
};

await serveAgent(
  createVercelHandler(
    { model, tools },
    async ({ input, model, tools, signal, onStepEnd }) => {
      const { text } = await generateText({
        model,
        tools,
        system,
        prompt: input.question,
        stopWhen: isStepCount(3),
        abortSignal: signal,
        onStepEnd,
      });
      return { answer: text };
    },
  ),
  vercelBridgeOptions,
);
