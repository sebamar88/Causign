# Causign CLI

**Behavioral Contract Testing for AI Agents.** Verify what agents do, not just what they say: which tools they request, with which arguments, what really executed, what was blocked, and which approvals were requested and how they ended. Approval assertions are not tied to a particular action in 0.2.2; `expect.tool(name).toHaveBeenApprovedBeforeExecution()`, which checks that each execution used its own granted approval, first ships in 0.3.0, not yet released.

Part of [Causign](https://github.com/sebamar88/Causign): behavioral contract testing for AI agents. Developer preview; keep all `@causign/*` packages at the same version.

## Try it

Node 22 or later.

```sh
npx --yes @causign/cli@0.2.2 init
npx --yes @causign/cli@0.2.2 inspect
npx --yes @causign/cli@0.2.2 run
```

The starter agent returns a local greeting; it calls no provider and runs no tools. In a project, install it with your scenarios' dependencies:

```sh
pnpm add -D @causign/cli @causign/sdk
```

## Commands

| Command                                                                        | Purpose                                      |
| ------------------------------------------------------------------------------ | -------------------------------------------- |
| `causign init`                                                                 | Create starter files                         |
| `causign inspect`                                                              | Validate definitions without starting agents |
| `causign run [files] [--config path] [--verbose] [--output-dir path] [--open]` | Execute and evaluate                         |
| `causign run --record-model file` / `--replay-model file`                      | Record or replay model responses (0.3.0)     |
| `causign report [--output-dir path] [--port number] [--no-open]`               | Browse completed runs locally                |
| `causign discover --path root`                                                 | Find agent definitions (preview)             |

Config defaults to `causign.config.ts`. `run` searches the config directory for `**/*.causign.ts`. Results, plans and traces are written to `.causign/results`. Importing config and scenario files executes your code.

## Results

| Result       | Exit | Meaning                                                    |
| ------------ | ---: | ---------------------------------------------------------- |
| PASS / SKIP  |    0 | Assertions passed; skips beside a judged scenario          |
| FAIL         |    1 | Recorded behavior violated a contract, or the agent threw  |
| ERROR        |    2 | The run could not be judged: provider, protocol, evaluator |
| INCOMPATIBLE |    3 | Required capability or protocol unavailable                |
| Interrupted  |  130 | Explicit user interruption                                 |

A suite in which every scenario is skipped exits 2 from 0.3.0, not yet
released, unless `--allow-all-skipped` is passed.

A `PASS` means the declared assertions passed within what the adapter reports. It does not guarantee agent safety, factual accuracy or business correctness, and Causign is not a sandbox.

## Documentation

[Getting started](https://github.com/sebamar88/Causign/blob/main/docs/getting-started.md) · [Scenarios](https://github.com/sebamar88/Causign/blob/main/docs/scenarios.md) · [Connect an agent](https://github.com/sebamar88/Causign/blob/main/docs/adapters.md) · [CI](https://github.com/sebamar88/Causign/blob/main/docs/ci.md) · [Reports](https://github.com/sebamar88/Causign/blob/main/docs/local-reports.md) · [Release notes](https://github.com/sebamar88/Causign/blob/main/docs/release-0.2.2.md)
