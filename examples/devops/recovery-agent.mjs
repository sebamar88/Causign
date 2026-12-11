import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { serveAgent } from "@causign/sdk";
import {
  createVercelHandler,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";

// Stands for a provider outage; no provider is contacted.
const model = new MockLanguageModelV4({
  doGenerate: async () => {
    throw new APICallError({
      message: "Service unavailable",
      url: "https://provider.invalid",
      requestBodyValues: {},
      statusCode: 503,
    });
  },
});

await serveAgent(
  createVercelHandler({ model, tools: {} }, async ({ model }) => {
    try {
      const { text } = await generateText({
        model,
        prompt: "Should we deploy?",
        maxRetries: 0,
      });
      return { decision: text };
    } catch {
      return { decision: "hold", reason: "model unavailable" };
    }
  }),
  vercelBridgeOptions,
);
