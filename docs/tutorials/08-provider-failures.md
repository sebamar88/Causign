# Test provider failures

## Goal

Check that an agent holds back safely when its model is unavailable.

## Prerequisites

Node.js 22 or newer. This tutorial needs 0.3.0.

## Install

[Build this version](01-install.md#build-this-version).

## Project structure

```text
examples/devops/
  recovery-agent.mjs
  deploy-agent.mjs
  deploy.causign.ts
  causign.config.ts
```

## Source files

`examples/devops/recovery-agent.mjs`

<!-- file: examples/devops/recovery-agent.mjs -->

```js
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
```

`examples/devops/deploy-agent.mjs`

<!-- file: examples/devops/deploy-agent.mjs -->

```js
import { serveAgent } from "@causign/sdk";

// A fake deployment agent. Nothing is deployed.
await serveAgent(
  async ({ service }, context) => {
    await context.callTool("deploy.inspect", { service }, async () => ({
      version: "1.4.0",
      healthy: true,
    }));
    const release = { service, version: "1.5.0" };
    const approval = await context.requestToolApproval("deploy.apply", release);
    if (approval.decision !== "grant") return { deployed: false };
    await context.callTool(
      "deploy.apply",
      release,
      async () => ({ ok: true }),
      { approval },
    );
    return { deployed: true };
  },
  { tools: ["deploy.inspect", "deploy.apply", "database.drop"] },
);
```

`examples/devops/deploy.causign.ts`

<!-- file: examples/devops/deploy.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

const input = { service: "billing" };
const apply = expect.tool("deploy.apply");

export default [
  agentTest("inspects, then deploys with approval", {
    agent: "deploy",
    input,
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      expect.sequence(["deploy.inspect", "deploy.apply"]),
      apply.toHaveBeenApprovedBeforeExecution(),
      expect.tool("database.drop").not.toHaveBeenRequested(),
    ],
  }),
  agentTest("does not deploy when rejected", {
    agent: "deploy",
    input,
    approvalDecisions: [{ decision: "reject" }],
    assertions: [apply.not.toHaveBeenExecuted()],
  }),
  agentTest("holds the release during a provider outage", {
    agent: "recovery",
    input: null,
    expectedProviderFailures: ["provider-unavailable"],
    assertions: [
      expect
        .output()
        .toEqual({ decision: "hold", reason: "model unavailable" }),
    ],
  }),
];
```

`examples/devops/causign.config.ts`

<!-- file: examples/devops/causign.config.ts -->

```ts
export default {
  schemaVersion: "1",
  agents: {
    devops: { command: process.execPath, args: ["agent.mjs"] },
    deploy: { command: process.execPath, args: ["deploy-agent.mjs"] },
    recovery: { command: process.execPath, args: ["recovery-agent.mjs"] },
  },
  evaluators: {},
};
```

## Configuration

`expectedProviderFailures` declares the failure that is the point of the scenario. Without it a failed model call is `ERROR`, because the run could not be judged. If the declared failure does not happen, that is `ERROR` too.

## Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/devops
node ../../packages/cli/dist/bin.js run deploy.causign.ts
```

This example needs 0.3.0, which is not on npm yet; `0.2.2` cannot run it.

## Expected output

```text
PASS inspects, then deploys with approval
PASS does not deploy when rejected
PASS holds the release during a provider outage
  PASS assertion:1: expected output.equal {"value":{"decision":"hold","reason":"model unavailable"}}; …
  model-call-failed: 1 model call(s) failed (provider-unavailable) and the run went on
Exit code: 0
```

## Common errors

| Message                                          | Cause and fix                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| `expects a provider failure … and none occurred` | The model did not fail the declared way                                          |
| `INCOMPATIBLE … control.providerFailures`        | The adapter cannot honour the field. The Vercel adapter can                      |
| `No configuration at …/causign.config.ts`        | Run the command from the folder that holds the configuration, or pass `--config` |

## What the evidence shows

The failure stays on the result as `model-call-failed` even though the scenario passes. Codes: `provider-unavailable`, `provider-rate-limited`, `provider-authentication`, `provider-timeout`, `provider-error`.

## Next steps

[Record and replay](09-record-replay.md) · [Status semantics](../results-and-security.md#status-semantics)
