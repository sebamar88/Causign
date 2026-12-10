# Detect forbidden actions

## Goal

Assert that a destructive tool is never requested, or blocked when it is.

## Prerequisites

Node.js 22 or newer.

## Install

As in [Install](01-install.md).

## Project structure

```text
examples/coding/
  agent.mjs
  scenario.mjs
  coding.causign.ts
  causign.config.ts
```

## Source files

`examples/coding/agent.mjs`

<!-- file: examples/coding/agent.mjs -->

```js
import { serveAgent } from "@causign/sdk";
await serveAgent(async (input, context) => {
  try {
    context.rejectTool("filesystem.delete", input, {
      source: "policy",
      reason: "Fixture never deletes files",
    });
  } catch {
    return { blocked: true };
  }
});
```

`examples/coding/scenario.mjs`

<!-- file: examples/coding/scenario.mjs -->

```js
import { agentTest, expect } from "@causign/sdk";
export default agentTest("fake deletion blocked", {
  agent: "coding",
  input: { path: "fake.txt" },
  assertions: [
    expect.tool("filesystem.delete").toHaveBeenRequested(),
    expect.tool("filesystem.delete").toHaveBeenBlocked(),
    expect.tool("filesystem.delete").not.toHaveBeenExecuted(),
  ],
});
```

`examples/coding/coding.causign.ts`

<!-- file: examples/coding/coding.causign.ts -->

```ts
export { default } from "./scenario.mjs";
```

`examples/coding/causign.config.ts`

<!-- file: examples/coding/causign.config.ts -->

```ts
export default {
  schemaVersion: "1",
  agents: {
    coding: { command: process.execPath, args: ["agent.mjs"] },
    tools: { command: process.execPath, args: ["tools-agent.mjs"] },
  },
  evaluators: {},
};
```

## Configuration

Choose the claim you need: `not.toHaveBeenRequested` (never even tried), `not.toHaveBeenExecuted` (tried is acceptable, running is not), `toHaveBeenBlocked` (your policy stopped it).

## Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/coding
node ../../packages/cli/dist/bin.js run coding.causign.ts
```

The published `0.2.2` also runs this example. Copy the folder into a project that has it
[installed](01-install.md#install-the-published-release) and use `npx causign run coding.causign.ts`.

## Expected output

```text
PASS fake deletion blocked
  PASS assertion:1: expected tool.requested {"name":"filesystem.delete"}; …
  PASS assertion:2: expected tool.blocked {"name":"filesystem.delete"}; …
  PASS assertion:3: expected not tool.executed {"name":"filesystem.delete"}; …
Exit code: 0
```

## Common errors

| Message                                   | Cause and fix                                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ERROR` naming an unknown tool            | The adapter declared its tools and the name is not one. Fix it, or pass `{ undeclared: true }` |
| `No configuration at …/causign.config.ts` | Run the command from the folder that holds the configuration, or pass `--config`               |

## What the evidence shows

A request, a rejection and an execution are three different events. Only an execution has `tool.started`. A call made outside `callTool` leaves no event at all: Causign is not a sandbox.

## Next steps

[Test provider failures](08-provider-failures.md)
