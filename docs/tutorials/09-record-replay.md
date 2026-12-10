# Record and replay model responses

## Goal

Run a scenario once against the model, then repeat it with the saved responses.

## Prerequisites

Node.js 22 or newer. Vercel AI SDK agents only. This tutorial needs 0.3.0.

## Install

[Build this version](01-install.md#build-this-version).

## Project structure

```text
examples/record-replay/
  agent.mjs
  order.causign.ts
  causign.config.ts
  changed.config.ts   the same agent with an edited prompt
```

## Source files

`examples/record-replay/agent.mjs`

<!-- file: examples/record-replay/agent.mjs -->

```js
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
```

`examples/record-replay/order.causign.ts`

<!-- file: examples/record-replay/order.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

export default agentTest("looks the order up before answering", {
  agent: "orders",
  input: { question: "Where is order 7?" },
  assertions: [
    expect.tool("order.lookup").toHaveBeenCompleted({
      input: { id: 7 },
      times: 1,
    }),
    expect.output().toEqual({ answer: "Order 7 has shipped." }),
  ],
});
```

`examples/record-replay/causign.config.ts`

<!-- file: examples/record-replay/causign.config.ts -->

```ts
export default {
  schemaVersion: "1",
  agents: {
    orders: { command: process.execPath, args: ["agent.mjs"] },
  },
  evaluators: {},
};
```

`examples/record-replay/changed.config.ts`

<!-- file: examples/record-replay/changed.config.ts -->

```ts
export default {
  schemaVersion: "1",
  agents: {
    orders: { command: process.execPath, args: ["agent.mjs", "v2"] },
  },
  evaluators: {},
};
```

## Configuration

Recording needs the real model and its credentials; replay needs neither. The example's mock model stands for it. Treat a recording as sensitive: it holds model responses.

## Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/record-replay
node ../../packages/cli/dist/bin.js run --record-model recording.json
node ../../packages/cli/dist/bin.js run --replay-model recording.json
node ../../packages/cli/dist/bin.js run --config changed.config.ts --replay-model recording.json
```

## Expected output

The first run passes and prints `Model recording: …`. The second passes and adds:

```text
model-replay: Model responses were replayed from a recording. These are not new inferences, and no usage, cost or latency of a live run was measured
Exit code: 0
```

The third is refused, because the request is no longer the recorded one:

```text
ERROR looks the order up before answering
  NOT_EVALUATED assertion:1: …
  unobservable: Model replay: model call 1 differs from the recorded request (model, prompt, tools or settings). Record again if the change is intended
Exit code: 2
```

## Common errors

| Message                                  | Cause and fix                                             |
| ---------------------------------------- | --------------------------------------------------------- |
| `recorded model responses were not used` | The agent made fewer calls than recorded                  |
| `Model replay: network access…`          | A replay is offline. Mock the tool that needs the network |
| `INCOMPATIBLE … control.modelReplay`     | The adapter cannot replay                                 |

## What the evidence shows

Tools still run during a replay; only the model is replaced. That differs from mocking, which replaces a tool and leaves the model live. A replay tests your code against yesterday's model answers, not the model.

## Next steps

[Replay constraints](../reference/artifacts.md#recording) · [Run in CI](11-ci.md)
