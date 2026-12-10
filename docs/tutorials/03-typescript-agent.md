# Test a custom TypeScript agent

## Goal

Instrument an agent of your own with the SDK and check which tool it uses.

## Prerequisites

Node.js 22.18 or newer, which runs TypeScript files directly. On older Node, compile first.

## Install

`npm install --save-dev @causign/cli@0.2.2 @causign/sdk@0.2.2` ([details](01-install.md)).

## Project structure

```text
examples/typescript/
  agent.ts
  causign.config.ts
  order.causign.ts
```

## Source files

`examples/typescript/agent.ts`

<!-- file: examples/typescript/agent.ts -->

```ts
import { serveAgent } from "@causign/sdk";

const orders: Record<number, string> = { 7: "shipped" };

await serveAgent(
  async (input, context) => {
    const { id } = input as { id: number };
    // Every effect goes through callTool, so Causign can observe or mock it.
    const status = await context.callTool(
      "order.lookup",
      { id },
      async () => orders[id] ?? "unknown",
    );
    return { answer: `Order ${id} is ${status}.` };
  },
  { tools: ["order.lookup", "order.cancel"] },
);
```

`examples/typescript/causign.config.ts`

<!-- file: examples/typescript/causign.config.ts -->

```ts
// Node 22.18 or newer runs this file directly.
export default {
  schemaVersion: "1",
  agents: {
    orders: {
      command: process.execPath,
      args: ["agent.ts"],
    },
  },
  evaluators: {},
};
```

`examples/typescript/order.causign.ts`

<!-- file: examples/typescript/order.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

export default agentTest("reads the order and cancels nothing", {
  agent: "orders",
  input: { id: 7 },
  assertions: [
    expect.tool("order.lookup").toHaveBeenCompleted({
      input: { id: 7 },
      times: 1,
    }),
    expect.tool("order.cancel").not.toHaveBeenRequested(),
    expect.output().toEqual({ answer: "Order 7 is shipped." }),
  ],
});
```

## Configuration

The `tools` list lets Causign reject an assertion that forbids a misspelled tool. stdout carries the protocol: write logs with `context.diagnostic` or to stderr.

## Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/typescript
node ../../packages/cli/dist/bin.js run
```

The published `0.2.2` also runs this example. Copy the folder into a project that has it
[installed](01-install.md#install-the-published-release) and use `npx causign run`.

## Expected output

```text
PASS reads the order and cancels nothing
  PASS assertion:1: expected tool.completed {"name":"order.lookup","input":{"id":7},…}; observed 1 matching observation(s); Recorded matching lifecycle evidence.
  PASS assertion:2: expected not tool.requested {"name":"order.cancel"}; observed No matching fact observed; …
  PASS assertion:3: expected output.equal {"value":{"answer":"Order 7 is shipped."}}; …
Exit code: 0
```

## Common errors

| Message                                   | Cause and fix                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| `Frame is not JSON`                       | Something printed to stdout. Use stderr                                                  |
| `Disconnected during handshake`           | The command crashed or never called `serveAgent`; run with `--verbose` to see its stderr |
| `No configuration at …/causign.config.ts` | Run the command from the folder that holds the configuration, or pass `--config`         |

## What the evidence shows

`tool.completed` means the real function ran and returned. A mock would not satisfy it. The negative assertion passes only because the trace is complete: from an interrupted run Causign reports `NOT_EVALUATED`.

## Next steps

[Mock tool executions](05-mock-tools.md) · [AgentContext reference](../reference/adapters.md#agentcontext)
