// A deterministic stand-in that answers the harness prompts. Not a provider.
import { MockLanguageModelV4 } from "ai/test";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** What the model says next, from the conversation so far. */
function answer({ prompt, responseFormat }) {
  const text = JSON.stringify(prompt);
  const asked = !prompt.some((message) => message.role === "tool");
  const cities = ["Salta", "Jujuy"].filter((city) => text.includes(city));
  if (asked && cities.length && text.includes("weather tool"))
    return cities.map((city, index) => ({
      type: "tool-call",
      toolCallId: `call-${index}`,
      toolName: "weather",
      input: JSON.stringify({ city }),
    }));
  return [
    {
      type: "text",
      text:
        responseFormat?.type === "json" ? '{"city":"Buenos Aires"}' : "hello",
    },
  ];
}
const finish = (content) => {
  const unified = content[0].type === "tool-call" ? "tool-calls" : "stop";
  return { unified, raw: unified };
};

export const model = new MockLanguageModelV4({
  doGenerate: async (options) => {
    const content = answer(options);
    return { content, finishReason: finish(content), usage, warnings: [] };
  },
  doStream: async (options) => {
    const content = answer(options);
    const chunks = content.flatMap((part) =>
      part.type === "text"
        ? [
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: part.text },
            { type: "text-end", id: "t" },
          ]
        : [part],
    );
    chunks.push({ type: "finish", finishReason: finish(content), usage });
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
