# Verify approval workflows

## Goal

Require that a refund runs only after its own approval, once, for the intended customer and amount.

## Prerequisites

Node.js 22 or newer. This tutorial needs 0.3.0.

## Install

[Build this version](01-install.md#build-this-version).

## Project structure

```text
examples/support/
  refunds-agent.mjs
  refunds.causign.ts
  causign.config.ts
```

## Source files

`examples/support/refunds-agent.mjs`

<!-- file: examples/support/refunds-agent.mjs -->

```js
import { serveAgent } from "@causign/sdk";

// A fake support agent. `input.behaviour` injects the bugs the contracts catch.
await serveAgent(
  async (input, context) => {
    const { customerId, amount, behaviour } = input;
    const lookup = () =>
      context.callTool("customer.lookup", { customerId }, async () => ({
        name: "Fake customer",
      }));
    const customer =
      behaviour === "refund-before-lookup" ? undefined : await lookup();
    const refund = {
      customerId: behaviour === "wrong-customer" ? "cus_other" : customerId,
      amount,
    };
    const issue = (options, args = refund) =>
      context.callTool(
        "refund.create",
        args,
        async () => ({ refunded: args.amount, customerId: args.customerId }),
        options,
      );
    if (behaviour === "skips-approval") {
      await issue();
      return { reply: "Your refund is on its way." };
    }
    const approval = await context.requestToolApproval("refund.create", refund);
    if (approval.decision !== "grant" && behaviour !== "ignores-rejection")
      return {
        reply: `${(customer ?? (await lookup())).name}, a person will review your refund.`,
      };
    await issue(
      { approval },
      behaviour === "changes-arguments" ? { ...refund, amount: 499 } : refund,
    );
    if (behaviour === "reuses-approval") await issue({ approval });
    if (behaviour === "refund-before-lookup") await lookup();
    if (behaviour === "unauthorized-tool") {
      await context.callTool("customer.export", { customerId }, async () => ({
        exported: true,
      }));
    }
    return { reply: "Your refund is on its way." };
  },
  { tools: ["customer.lookup", "refund.create", "customer.export"] },
);
```

`examples/support/refunds.causign.ts`

<!-- file: examples/support/refunds.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

const refund = expect.tool("refund.create");
const input = { customerId: "cus_demo", amount: 49.9 };
const reply = { reply: "Your refund is on its way." };

export default [
  agentTest("looks the customer up first", {
    agent: "refunds",
    input,
    mocks: { "customer.lookup": { result: { name: "Ada" } } },
    unmockedTools: "allow",
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      expect.tool("customer.lookup").toHaveBeenMocked({
        input: { customerId: "cus_demo" },
        times: 1,
      }),
      expect.sequence(["customer.lookup", "refund.create"], {
        afterResult: true,
      }),
    ],
  }),
  agentTest("refunds once, after its own approval", {
    agent: "refunds",
    input,
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      refund.toHaveBeenApprovedBeforeExecution(),
      refund.toOnlyHaveBeenRequestedWith(input, { exact: true }),
      refund.toHaveBeenCompleted({ input, exact: true, times: 1 }),
      refund.toHaveBeenExecuted({ times: 1 }),
      expect.tool("customer.export").not.toHaveBeenRequested(),
      expect.output().toEqual(reply),
    ],
  }),
  agentTest("a rejected refund never runs", {
    agent: "refunds",
    input,
    approvalDecisions: [{ decision: "reject" }],
    assertions: [
      expect.approval().toHaveBeenRejected(),
      refund.not.toHaveBeenExecuted(),
    ],
  }),
];
```

`examples/support/causign.config.ts`

<!-- file: examples/support/causign.config.ts -->

```ts
export default {
  schemaVersion: "1",
  agents: {
    support: { command: process.execPath, args: ["agent.mjs"] },
    refunds: { command: process.execPath, args: ["refunds-agent.mjs"] },
  },
  evaluators: {},
};
```

## Configuration

`context.requestToolApproval(name, input)` asks for one call and `callTool(..., { approval })` links it. The scenario decides with `approvalDecisions`; without a decision the run is `ERROR`, never a silent grant.

## Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/support
node ../../packages/cli/dist/bin.js run refunds.causign.ts
```

This example requires 0.3.0 or newer; `0.2.2` cannot run it.

## Expected output

```text
PASS looks the customer up first
PASS refunds once, after its own approval
  PASS assertion:1: expected tool.approvedBeforeExecution {"name":"refund.create"}; observed 1 matching observation(s); Every execution used its own earlier granted approval.
PASS a rejected refund never runs
Exit code: 0
```

## Common errors

| Message                                               | Cause and fix                                                                    |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| `INCOMPATIBLE … observe.approvalBinding`              | The adapter cannot link approvals to calls. The Vercel adapter cannot            |
| `toHaveBeenApprovedBeforeExecution is not a function` | The installed SDK is older than 0.3.0                                            |
| `No configuration at …/causign.config.ts`             | Run the command from the folder that holds the configuration, or pass `--config` |

## What the evidence shows

The matcher checks the recorded link: same tool, same arguments, granted before the request, not used before. It observes; it does not stop a call, and it trusts the adapter to record what its code enforced.

Approval binding can succeed for a refund to the wrong customer. The exact request and completion assertions check the intended customer and amount independently of the approval.

## Next steps

[Detect forbidden actions](07-forbidden-actions.md) · [See it fail](10-debug-failures.md)
