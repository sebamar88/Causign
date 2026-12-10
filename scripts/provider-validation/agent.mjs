// An agent over a real model, for scripts/provider-validation/run.mjs.
// usage: node agent.mjs <provider> <model> <effects file>
// Each real tool execution is written to the effects file: an oracle that does
// not depend on anything Causign records.
import { appendFileSync } from "node:fs";
import { generateText, isStepCount, jsonSchema, Output, streamText } from "ai";
import * as sdk from "../../packages/sdk/dist/index.js";
import * as vercel from "../../packages/adapter-vercel/dist/index.js";

const [provider, modelId, effects] = process.argv.slice(2);

/** Provider packages are not dependencies of this repository. Install the one
 * you validate, for example `pnpm add -w -D @ai-sdk/openai`. */
async function loadModel() {
  if (provider === "mock") return (await import("./mock.mjs")).model;
  if (provider === "ollama") {
    // Loaded as TypeScript: Node 22.18 or newer.
    const { ollamaModel } =
      await import("../../examples/marketing-analytics/src/ollama.ts");
    return ollamaModel(modelId, {
      seed: 7,
      origin: process.env.OLLAMA_ORIGIN,
    });
  }
  const [name, factory] = {
    openai: ["@ai-sdk/openai", "createOpenAI"],
    anthropic: ["@ai-sdk/anthropic", "createAnthropic"],
    google: ["@ai-sdk/google", "createGoogleGenerativeAI"],
  }[provider];
  const library = await import(name);
  return library[factory]()(modelId);
}

const weather = {
  description: "Current weather in one city.",
  inputSchema: jsonSchema(
    {
      type: "object",
      properties: { city: { type: "string" } },
      required: ["city"],
      additionalProperties: false,
    },
    {
      validate: (value) =>
        typeof value?.city === "string"
          ? { success: true, value }
          : { success: false, error: new Error("city must be a string") },
    },
  ),
  execute: async ({ city }) => {
    appendFileSync(effects, `weather ${city.toLowerCase()}\n`);
    return { city, celsius: 21 };
  },
};

await sdk.serveAgent(
  vercel.createVercelHandler(
    { model: await loadModel(), tools: { weather } },
    async ({ input, model, tools, signal, onStepEnd }) => {
      const options = {
        model,
        tools,
        prompt: input.prompt,
        abortSignal: signal,
        stopWhen: isStepCount(4),
        maxOutputTokens: 300,
        maxRetries: 0,
        ...(input.structured
          ? {
              output: Output.object({
                schema: jsonSchema({
                  type: "object",
                  properties: { city: { type: "string" } },
                  required: ["city"],
                  additionalProperties: false,
                }),
              }),
            }
          : {}),
      };
      if (input.stream) {
        const result = streamText({ ...options, onStepEnd });
        return { reply: await result.text };
      }
      const result = await generateText({ ...options, onStepEnd });
      return input.structured ? result.output : { reply: result.text };
    },
  ),
  vercel.vercelBridgeOptions,
);
