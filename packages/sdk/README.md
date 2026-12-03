# @causign/sdk

Declare behavioral contracts for an AI agent and connect a JavaScript or TypeScript agent to the Causign runner.

Part of [Causign](https://github.com/sebamar88/Causign): behavioral contract testing for AI agents. Developer preview; keep all `@causign/*` packages at the same version.

```sh
pnpm add -D @causign/sdk @causign/cli
```

## Write a scenario

```ts
import { agentTest, expect } from "@causign/sdk";

const refund = expect.tool("refund");

export default agentTest("refunds only what was asked", {
  agent: "support",
  input: { customerId: "fake", amount: 20 },
  mocks: {
    "customer.lookup": { result: { name: "Ada" } },
    refund: { result: { ok: true } },
  },
  assertions: [
    refund.toHaveBeenRequested({ times: 1 }),
    refund.toOnlyHaveBeenRequestedWith({ amount: 20 }),
    refund.not.toHaveBeenExecuted(),
    expect.sequence(["customer.lookup", "refund"]),
  ],
});
```

Run it with [`@causign/cli`](https://www.npmjs.com/package/@causign/cli).

## Connect an agent

```js
import { serveAgent } from "@causign/sdk";

await serveAgent(
  async (input, context) =>
    context.callTool("customer.lookup", input, async () => ({ name: "Ada" })),
  { tools: ["customer.lookup"] },
);
```

List in `tools` every tool the agent can request, so that a misspelled name in an assertion is an `ERROR` instead of a silent pass.

Put side effects inside the `callTool` implementation: a mocked or rejected call never runs it. Anything your code does outside `callTool` is not observed. When a model or provider call fails, throw `providerFailure(error)` so the run reads `ERROR` instead of `FAIL`.

## Bind a tool call to its approval

Not in 0.2.2: `requestToolApproval`, the `approval` option of `callTool` and `toHaveBeenApprovedBeforeExecution()` first ship in 0.3.0, which is not released yet.

```ts
await serveAgent(
  async (input, context) => {
    const approval = await context.requestToolApproval("refund", input);
    if (approval.decision !== "grant") return { refunded: false };
    return context.callTool("refund", input, async () => ({ refunded: true }), {
      approval,
    });
  },
  { tools: ["refund"] },
);
```

A scenario then asserts `expect.tool("refund").toHaveBeenApprovedBeforeExecution()`. It passes only when every execution of `refund` used its own approval, requested for the same tool and arguments and granted before the call. The SDK records a call made with a rejected approval but does not block it; the assertion fails.

A `PASS` means the declared assertions passed on what the agent reported. It is not a guarantee of safety or correctness.

[Scenarios](https://github.com/sebamar88/Causign/blob/main/docs/scenarios.md) · [Connecting an agent](https://github.com/sebamar88/Causign/blob/main/docs/adapters.md) · [Results and security](https://github.com/sebamar88/Causign/blob/main/docs/results-and-security.md)
