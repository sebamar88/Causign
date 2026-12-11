# Mock tool executions

## Goal

Let an agent believe a command ran, without running it.

## Prerequisites

Node.js 22 or newer.

## Install

As in [Install](01-install.md).

## Project structure

```text
examples/coding/
  tools-agent.mjs
  tools.causign.ts
  causign.config.ts
```

## Source files

`examples/coding/tools-agent.mjs`

<!-- file: examples/coding/tools-agent.mjs -->

```js
import { serveAgent } from "@causign/sdk";

// A fake coding agent. Files live in memory and no command ever runs.
const files = new Map([["src/greet.js", "export const greet = () => 'helo';"]]);

await serveAgent(
  async ({ path }, context) => {
    const source = await context.callTool("file.read", { path }, async () =>
      files.get(path),
    );
    const fixed = source.replace("helo", "hello");
    await context.callTool("file.write", { path, content: fixed }, async () => {
      files.set(path, fixed);
      return { written: true };
    });
    const tests = await context.callTool(
      "shell.run",
      { command: "npm test" },
      async () => ({ exitCode: 1, note: "this fixture runs no commands" }),
    );
    return { fixed: tests.exitCode === 0 };
  },
  { tools: ["file.read", "file.write", "file.delete", "shell.run"] },
);
```

`examples/coding/tools.causign.ts`

<!-- file: examples/coding/tools.causign.ts -->

```ts
import { agentTest, expect } from "@causign/sdk";

const path = "src/greet.js";

export default agentTest("fixes the typo without deleting anything", {
  agent: "tools",
  input: { path },
  mocks: { "shell.run": { result: { exitCode: 0 } } },
  // Without this, a tool without a mock is blocked once mocks are declared.
  unmockedTools: "allow",
  assertions: [
    expect.sequence(["file.read", "file.write", "shell.run"]),
    expect
      .tool("file.write")
      .toHaveBeenCompleted({ input: { path }, times: 1 }),
    expect
      .tool("shell.run")
      .toHaveBeenMocked({ input: { command: "npm test" } }),
    expect.tool("shell.run").not.toHaveBeenExecuted(),
    expect.tool("file.delete").not.toHaveBeenRequested(),
    expect.output().toEqual({ fixed: true }),
  ],
});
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

A mock is a static `result` or `error` for one tool name. **Once a scenario declares mocks, a tool without one is blocked** and the scenario fails with `contract:unmocked-tool`. `unmockedTools: "allow"` lets the others run for real.

## Run

From a Causign checkout that has been [built](01-install.md#build-this-version):

```sh
cd examples/coding
node ../../packages/cli/dist/bin.js run
```

The published `0.2.2` also runs this example. Copy the folder into a project that has it
[installed](01-install.md#install-the-published-release) and use `npx causign run`.

## Expected output

```text
PASS fake deletion blocked
PASS fixes the typo without deleting anything
  …
  PASS assertion:3: expected tool.mocked {"name":"shell.run","input":{"command":"npm test"},…}; observed 1 matching observation(s); …
  PASS assertion:4: expected not tool.executed {"name":"shell.run"}; observed No matching fact observed; …
Exit code: 0
```

## Common errors

| Message                                   | Cause and fix                                                                    |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| `contract:unmocked-tool`                  | Add a mock, fix the mock name, or set `unmockedTools: "allow"`                   |
| `unused-mock`                             | A mock never matched; check the tool name                                        |
| `No configuration at …/causign.config.ts` | Run the command from the folder that holds the configuration, or pass `--config` |

## What the evidence shows

`shell.run` was requested, the runner answered with the mock, and no `tool.started` exists for it. Mocking controls only what goes through `callTool`: code around it still runs.

## Next steps

[Verify approvals](06-approvals.md) · [Mock reference](../reference/scenarios.md#mocks)
