# Run your first test

## Goal

Run a scenario without credentials or network access, and open its report.

## Prerequisites

[Causign installed](01-install.md).

## Install

Nothing more: the starter imports no package.

## Project structure

`causign init` creates three files:

```text
causign.config.ts   which command starts each agent
sample.causign.ts   one scenario
sample-agent.mjs    an agent that answers a greeting
```

## Source files

`causign init` writes them; open them after step one. The agent speaks the `causign/1` protocol by hand so it needs no dependency. Your agents will use the SDK, as in [the next tutorial](03-typescript-agent.md).

## Configuration

`causign.config.ts` maps the agent name `sample` to `node sample-agent.mjs`. [All properties](../reference/configuration.md).

## Run

```sh
npx causign init
npx causign inspect
npx causign run
npx causign report
```

`inspect` validates definitions without starting an agent. `report` serves the saved results on `127.0.0.1` until Ctrl+C.

## Expected output

```text
PASS sample-greeting
  PASS greeting: expected output.equal {"value":{"greeting":"Hello from Causign"}}; observed {"greeting":"Hello from Causign"}; Compared structural final JSON output.
    evidence: {"kind":"message","messageId":"sample_4"}
Exit code: 0
```

## Common errors

| Message                                 | Cause and fix                                                             |
| --------------------------------------- | ------------------------------------------------------------------------- |
| `init` refuses to write                 | A target file exists. Reuse it, or start in an empty folder               |
| `No scenarios matched discovery/filter` | Scenario files must end in `.causign.ts`, or be named on the command line |

## What the evidence shows

Every assertion points to the protocol message that decided it. `sample_4` is the agent's `run.completed`. The plan (what was asked), the trace (what happened) and the results are saved under `.causign/results`.

## Next steps

[Test a TypeScript agent](03-typescript-agent.md).
