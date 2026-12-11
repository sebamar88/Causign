<p align="center"><img src="docs/assets/causign-banner.svg" alt="Causign, behavioral contract testing for AI agents: a scenario requires a refund to run once and only after its own approval, and the recorded run passes" width="100%"></p>

<p align="center">
<a href="https://github.com/sebamar88/Causign/actions/workflows/ci.yml"><img src="https://github.com/sebamar88/Causign/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status on main"></a>
<a href="https://www.npmjs.com/package/@causign/cli"><img src="https://img.shields.io/npm/v/%40causign%2Fcli" alt="Version on npm"></a>
<img src="https://img.shields.io/node/v/%40causign%2Fcli" alt="Required Node.js version">
<a href="LICENSE"><img src="https://img.shields.io/github/license/sebamar88/Causign" alt="License"></a>
</p>

<p align="center"><strong>Behavioral Contract Testing for AI Agents.</strong><br>Verify what agents do, not just what they say.</p>

<p align="center"><a href="#quick-start">Quick start</a> · <a href="docs/README.md">Documentation</a> · <a href="examples/README.md">Examples</a> · <a href="docs/reference/README.md">API reference</a> · <a href="CHANGELOG.md">Changelog</a></p>

> **Developer preview.** npm has **0.2.2**. These pages also describe **0.3.0, not yet published**; what needs it is marked _(0.3.0)_.

## A right answer is not right behaviour

A support agent answers _"Your refund is on its way."_ The answer is correct. It also issued the refund without waiting for approval.

```ts
assertions: [
  expect.output().toEqual({ reply: "Your refund is on its way." }), // passes
  expect.tool("refund.create").toHaveBeenApprovedBeforeExecution(), // fails
],
```

```text
FAIL refund without asking
  PASS assertion:1: expected output.equal …
  FAIL assertion:2: expected tool.approvedBeforeExecution {"name":"refund.create"}; … has no approval.
```

A test of the final text passes this bug. [Run it](docs/tutorials/10-debug-failures.md) _(0.3.0)_.

## Why Causign

You state which actions an agent must, may and must not take. Causign runs the agent, decides what each tool call is allowed to do, checks what was recorded and keeps the evidence.

| Fact      | Means                         | Proves it ran? |
| --------- | ----------------------------- | -------------- |
| Requested | The agent asked for the tool  | no             |
| Executed  | The real function started     | yes            |
| Mocked    | The scenario answered instead | no             |
| Rejected  | It was blocked before running | no             |

It checks tool requests, executions, arguments, order, counts, mocks, rejections, approvals, provider failures and the final output.

It sits beside your unit tests and output evals, and is not monitoring, authorization or a sandbox. [How they differ](docs/explanation/testing-approaches.md).

## Quick start

Node.js 22 or newer. No credentials, no model calls.

```sh
mkdir agent-tests && cd agent-tests
npm init -y && npm pkg set type=module
npm install --save-dev @causign/cli@0.2.2 @causign/sdk@0.2.2
npx causign init      # config, one scenario, one agent
npx causign inspect   # validate without running
npx causign run
npx causign report    # open the results in your browser
```

With pnpm: `pnpm add -D @causign/cli@0.2.2 @causign/sdk@0.2.2`, then `pnpm exec causign …`.

```text
PASS sample-greeting
  PASS greeting: expected output.equal {"value":{"greeting":"Hello from Causign"}}; …
Exit code: 0
```

To try 0.3.0, [build this repository](docs/tutorials/01-install.md#build-this-version).

## What you can test

| Feature                              | Example                                                        |
| ------------------------------------ | -------------------------------------------------------------- |
| Declarative contracts                | `agentTest("…", { agent, input, assertions })`                 |
| Tool interception                    | Every call through `callTool` waits for the runner             |
| Static mocks                         | `mocks: { charge: { error: { message: "declined" } } }`        |
| Argument assertions                  | `.toOnlyHaveBeenRequestedWith({ amount: 20 })`                 |
| Counts and order                     | `{ times: 1 }`, `expect.sequence(["lookup", "refund"])`        |
| Approval binding _(0.3.0)_           | `.toHaveBeenApprovedBeforeExecution()`                         |
| Capability negotiation               | Missing evidence is `INCOMPATIBLE`, never a silent pass        |
| Model record and replay _(0.3.0)_    | `run --record-model` / `--replay-model`                        |
| Expected provider failures _(0.3.0)_ | `expectedProviderFailures: ["provider-timeout"]`               |
| Run fingerprints _(0.3.0)_           | Build, adapter, scenario, configuration and model in artifacts |
| Environment policy _(0.3.0)_         | `inheritEnv: ["OPENAI_API_KEY"]`                               |
| Redaction rules _(0.3.0)_            | `redaction: { fields: ["password"] }`                          |
| Local reports                        | `causign report`                                               |
| Any language                         | The [`causign/1`](docs/protocol-v1.md) JSONL protocol          |
| CI                                   | Distinct [exit codes](#ci)                                     |

[Matchers and options](docs/reference/scenarios.md).

## Approval binding

_(0.3.0)_ An approval is worth something only if it covers the call that ran. The agent asks for one call and links the answer to it:

```js
const approval = await context.requestToolApproval("refund.create", refund);
if (approval.decision === "grant")
  await context.callTool("refund.create", refund, issueRefund, { approval });
```

The scenario answers with `approvalDecisions: [{ decision: "grant" }]` or `"reject"`; with no decision the run is `ERROR`, never a silent grant. `toHaveBeenApprovedBeforeExecution()` passes only if every execution used its own earlier approval for the same tool and arguments. It checks what was recorded and does not block the call. The Vercel adapter cannot link approvals, so such a scenario is `INCOMPATIBLE` there. [Tutorial](docs/tutorials/06-approvals.md).

## Test a real agent

An existing Vercel AI SDK application, put under test without changing it. [Full tutorial](docs/tutorials/04-vercel-agent.md).

```sh
npm install --save-dev @causign/cli@0.2.2 @causign/sdk@0.2.2 @causign/adapter-vercel@0.2.2 ai@7.0.127
```

**1. Your application**, `my-app.mjs`. It uses a mock model so that it runs without a key.

<details>
<summary>my-app.mjs</summary>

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

</details>

**2. Instrument it**, `agent.mjs`:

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

**3. Configure**, `causign.config.ts`:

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

**4 and 5. Scenario and assertions**, `weather.causign.ts`:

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

**6. Run** `npx causign run`.

**7. Result:**

```text
PASS answers from the weather tool
  PASS assertion:1: expected tool.completed {"name":"weather","input":{"city":"Lima"},…}; observed 1 matching observation(s); …
  PASS assertion:2: expected output.equal {"value":{"answer":"It is 18 degrees in Lima."}}; …
Exit code: 0
```

**8. Inspect the evidence** with `npx causign report`, or `--verbose` to print each reference.

## Model record and replay

_(0.3.0, Vercel AI SDK adapter)_

```sh
causign run --record-model recording.json   # live: calls your model and saves its responses
causign run --replay-model recording.json   # answers from the file; no credentials, no network
```

|           | Replaces              | Model      | Tools  |
| --------- | --------------------- | ---------- | ------ |
| Tool mock | One tool              | live       | mocked |
| Replay    | The model's responses | not called | run    |

A request that differs from the recorded one, an extra call or an unused response is `ERROR`; a replay never falls back to the model. Incomplete recordings, redacted responses and streams that failed midway cannot be replayed. The agent process is offline during a replay, so tools that need the network must be mocked; child processes are not covered. [Tutorial](docs/tutorials/09-record-replay.md) · [constraints](docs/reference/artifacts.md#recording).

## Reports

![A failed approval contract in the local report viewer](docs/images/report-approval.png)

<details>
<summary>More screenshots: passing run, timeline, protocol error, replay</summary>

![A run where every assertion passed](docs/images/report-pass.png)
![The ordered events of one run](docs/images/report-timeline.png)
![A run that could not be judged because the agent wrote logs to stdout](docs/images/report-error.png)
![A replayed run, labelled as not live](docs/images/report-replay.png)

</details>

The viewer is local and read-only. [Local reports](docs/local-reports.md).

## Compatibility

| Agent                                               | Implemented                  | Tested                                           | Status                          |
| --------------------------------------------------- | ---------------------------- | ------------------------------------------------ | ------------------------------- |
| Vercel AI SDK, `ai` `>=7.0.100 <7.1.0`              | yes                          | CI with mock models; live only with local Ollama | Supported                       |
| Your TypeScript or JavaScript agent, `@causign/sdk` | yes                          | CI                                               | Supported                       |
| Python over JSONL                                   | protocol only                | one test fixture                                 | Partial: there is no Python SDK |
| Claude Code                                         | output only                  | not in release acceptance                        | Preview                         |
| Codex                                               | discovery; execution blocked | not in release acceptance                        | Preview                         |
| Other adapters, `causign/1` or runtime plugins      | yes                          | [conformance guide](docs/adapter-conformance.md) | Yours to verify                 |
| Hosted model providers (OpenAI, Anthropic, Gemini)  | through your agent           | no                                               | Unverified                      |

## CI

```yaml
name: Agent tests
on: [push, pull_request]
jobs:
  agents:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npx causign run
```

| Exit | Result                                                 |
| ---: | ------------------------------------------------------ |
|    0 | `PASS`, skips allowed beside it                        |
|    1 | `FAIL`                                                 |
|    2 | `ERROR`; _(0.3.0)_ also when every scenario is skipped |
|    3 | `INCOMPATIBLE`                                         |
|  130 | Interrupted                                            |

`ERROR` wins over `INCOMPATIBLE`, which wins over `FAIL`. Artifacts hold prompts, arguments and outputs: [upload them with care](docs/tutorials/11-ci.md).

## Architecture

```mermaid
flowchart LR
    CLI["CLI"] --> CORE["Core runner"]
    SDK["SDK scenarios"] --> CLI
    PLUG["Runtime plugins"] -.-> CLI
    CORE <-->|"causign/1"| ADAPT["Adapter"]
    ADAPT --> AGENT["Your agent"]
    CORE --> ART[("Plans, traces, results")]
    ART --> VIEW["Report viewer"]
```

[Architecture](docs/explanation/architecture.md). Packages: `protocol`, `core`, `sdk`, `cli`, `adapter-vercel`, `runtime`, `adapter-claude-code`, `adapter-codex`, all under `@causign/` at one version.

## Security and limitations

- Causign trusts the instrumented adapter and does not see what happens outside it.
- It is not a sandbox and not production authorization.
- A `PASS` covers your assertions on one run; it is not a safety guarantee.
- Redaction is best effort.
- Live models are not deterministic, and replay does not isolate child processes.
- On Windows a detached child of an agent can outlive the run.

[Results, evidence and security](docs/results-and-security.md).

## Roadmap

Directions under consideration. **None of these exists today**: behavioral regression comparison, statistical testing over repeated runs, OpenTelemetry exporters and integration with external observability tools, a native Python SDK, multi-agent contracts and causal evidence across processes.

## Documentation

| I want to                 | Read                                                       |
| ------------------------- | ---------------------------------------------------------- |
| Learn step by step        | [Tutorials](docs/README.md#tutorials-learn-by-doing)       |
| Solve a task              | [How-to guides](docs/README.md#how-to-guides-solve-a-task) |
| Look something up         | [Reference](docs/reference/README.md)                      |
| Understand the guarantees | [Explanation](docs/explanation/README.md)                  |

Coding assistants can use the [Causign skill](skills/causign/SKILL.md).

## Contributing and license

See [CONTRIBUTING](CONTRIBUTING.md) and [SECURITY](SECURITY.md); report bugs in [issues](https://github.com/sebamar88/Causign/issues). [Apache-2.0](LICENSE).
