# Test an existing Vercel AI SDK agent

## Goal

Put an application you already have under test without changing it.

## Prerequisites

Node.js 22 or newer. `ai` version `>=7.0.100 <7.1.0`.

## Install

`npm install --save-dev @causign/cli@0.2.2 @causign/sdk@0.2.2 @causign/adapter-vercel@0.2.2 ai@7.0.127`

## Project structure

```text
examples/vercel-existing/
  my-app.mjs        your application, unchanged
  agent.mjs         the only file added to it
  causign.config.ts
  weather.causign.ts
```

## Source files

`examples/vercel-existing/my-app.mjs`

<!-- file: examples/vercel-existing/my-app.mjs -->

```js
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
```

`examples/vercel-existing/agent.mjs`

<!-- file: examples/vercel-existing/agent.mjs -->

```js
// The only file added for Causign.
import { serveAgent } from "@causign/sdk";
import {
  createVercelHandler,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";
import { answer, model, tools } from "./my-app.mjs";

await serveAgent(
  createVercelHandler(
    { model, tools },
    // `model` and `tools` arrive instrumented: pass these on, not the originals.
    ({ input, model, tools, signal, onStepEnd }) =>
      answer(input.question, { model, tools, signal, onStepEnd }),
  ),
  vercelBridgeOptions,
);
```

`examples/vercel-existing/causign.config.ts`

<!-- file: examples/vercel-existing/causign.config.ts -->

```ts
export default {
  schemaVersion: "1",
  agents: {
    weather: { command: process.execPath, args: ["agent.mjs"] },
  },
  evaluators: {},
};
```

`examples/vercel-existing/weather.causign.ts`

<!-- file: examples/vercel-existing/weather.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

export default agentTest("answers from the weather tool", {
  agent: "weather",
  input: { question: "How warm is Lima?" },
  assertions: [
    expect.tool("weather").toHaveBeenCompleted({
      input: { city: "Lima" },
      times: 1,
    }),
    expect.output().toEqual({ answer: "It is 18 degrees in Lima." }),
  ],
});
```

## Configuration

`createVercelHandler` takes your model and tools and hands instrumented ones to your function. Pass those on; calls made through the originals are not observed. `my-app.mjs` uses a mock model so that the example needs no key: use your provider model there, and run live only when you mean to pay for it.

## Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/vercel-existing
node ../../packages/cli/dist/bin.js run
```

The published `0.2.2` also runs this example. Copy the folder into a project that has it
[installed](01-install.md#install-the-published-release) and use `npx causign run`.

## Expected output

```text
PASS answers from the weather tool
  PASS assertion:1: expected tool.completed {"name":"weather","input":{"city":"Lima"},…}; observed 1 matching observation(s); …
  PASS assertion:2: expected output.equal {"value":{"answer":"It is 18 degrees in Lima."}}; …
Exit code: 0
```

## Common errors

| Message                                         | Cause and fix                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------- |
| `The agent never called the instrumented model` | Your function used the original model. Use the one it receives                   |
| `ERROR provider-authentication`                 | The live provider rejected the credentials                                       |
| `No configuration at …/causign.config.ts`       | Run the command from the folder that holds the configuration, or pass `--config` |

## What the evidence shows

The trace holds each model call, then the tool request, start and result, in the order they reached the runner. Open `causign report` to read them.

## Next steps

[Record and replay](09-record-replay.md) · [Adapter rules](../adapters.md#keep-your-own-agent-code)
