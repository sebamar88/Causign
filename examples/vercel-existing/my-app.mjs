// Your application. It knows nothing about Causign.
import { generateText, isStepCount, jsonSchema } from "ai";
import { MockLanguageModelV4 } from "ai/test";

const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
// Replace with your provider model. This stand-in needs no credentials.
export const model = new MockLanguageModelV4({
  doGenerate: async ({ prompt }) =>
    prompt.some((message) => message.role === "tool")
      ? {
          content: [{ type: "text", text: "It is 18 degrees in Lima." }],
          finishReason: { unified: "stop", raw: "stop" },
          usage,
          warnings: [],
        }
      : {
          content: [
            {
              type: "tool-call",
              toolCallId: "call-1",
              toolName: "weather",
              input: '{"city":"Lima"}',
            },
          ],
          finishReason: { unified: "tool-calls", raw: "tool-calls" },
          usage,
          warnings: [],
        },
});

export const tools = {
  weather: {
    description: "Current weather of a city",
    inputSchema: jsonSchema({
      type: "object",
      properties: { city: { type: "string" } },
      required: ["city"],
      additionalProperties: false,
    }),
    execute: async ({ city }) => ({ city, celsius: 18 }),
  },
};

export async function answer(question, options) {
  const result = await generateText({
    model: options.model,
    tools: options.tools,
    prompt: question,
    stopWhen: isStepCount(5),
    abortSignal: options.signal,
    onStepEnd: options.onStepEnd,
  });
  return { answer: result.text };
}
