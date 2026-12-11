# Results, evidence and security

## Artifacts

`run --verbose` prints expected/observed values, reasons and evidence references,
plus bounded diagnostics. Each suite receives a unique results directory beneath
`.causign/results` by default.

| Artifact       | Contents                                                                      |
| -------------- | ----------------------------------------------------------------------------- |
| `results.json` | Version, results, diagnostics, exit code and artifact manifest                |
| Plan files     | `{ schemaVersion: '1', plan: RunPlan }`                                       |
| Trace files    | Protocol facts, coverage, receive order, completeness and terminal provenance |

Plans, traces and results record the Causign version that produced them in
`metadata["causign.version"]`. See the [version rule](protocol-v1.md#version-rule).

Use manifest paths rather than deriving filenames from scenario IDs. Plans are
decisions; traces are facts; assertions are claims with message/operation, metric
or evaluator evidence. Inputs/outputs and diagnostics may contain sensitive data;
choose artifact visibility and retention appropriate to your project.

### Identity of a run

From 0.3.0, not yet released, plans and results also record in `metadata`:

| Key                     | Meaning                                                     |
| ----------------------- | ----------------------------------------------------------- |
| `causign.build`         | Digest of the built `@causign/core` and `@causign/protocol` |
| `causign.adapter`       | Name and version the adapter declared                       |
| `causign.scenario`      | Digest of the scenario                                      |
| `causign.configuration` | Digest of the agent entry and its evaluators                |
| `causign.models`        | Providers and models the adapter reported (results only)    |

Digests are SHA-256 of JSON with sorted keys, computed after redaction, so no
secret value takes part. The configuration holds paths, so it differs between
checkouts. A missing key means unknown, as in artifacts from earlier versions.
None of this makes a live run reproducible: a provider can change what it serves
under one model name.

## Status semantics

| Status         | Meaning                                                               |
| -------------- | --------------------------------------------------------------------- |
| `PASS`         | Every declared assertion passed on what the adapter reported          |
| `FAIL`         | Recorded behavior violated an assertion, or the agent itself failed   |
| `ERROR`        | The run could not be judged                                           |
| `INCOMPATIBLE` | The adapter or protocol cannot provide required evidence; nothing ran |
| `SKIP`         | The scenario has a `skipReason`                                       |

**A `PASS` is not a guarantee** that the agent is safe, that its answer is true,
or that business rules hold. It covers the assertions you wrote, in this run,
within what the adapter can observe.

| What happened                                                | Status         | Diagnostic                                   |
| ------------------------------------------------------------ | -------------- | -------------------------------------------- |
| Model asked for something forbidden or invalid               | `FAIL`         | the assertion                                |
| Agent or domain code threw; tool error escaped               | `FAIL`         |                                              |
| Tool failed and the agent handled it                         | by assertions  |                                              |
| Provider unreachable or 5xx                                  | `ERROR`        | `provider-unavailable`                       |
| Provider 429                                                 | `ERROR`        | `provider-rate-limited`                      |
| Provider 401 or 403                                          | `ERROR`        | `provider-authentication`                    |
| Provider timeout                                             | `ERROR`        | `provider-timeout`                           |
| Any other failed model call, including 400                   | `ERROR`        | `provider-error`                             |
| Scenario timeout, crash, protocol violation                  | `ERROR`        | `interrupted`, `execution-error`, and others |
| Evaluator threw or returned nonsense                         | `ERROR`        | the assertion                                |
| Missing capability or protocol version                       | `INCOMPATIBLE` | `negotiation`                                |
| Tool or approval violation recorded, whatever happened after | `FAIL`         | the error is kept                            |

A 400 can be the agent's own fault (an oversized or malformed request). It reads
`ERROR`, so treat repeated `provider-error` results as something to investigate.
A violation already on record keeps the scenario `FAIL` through an outage, crash
or timeout. A violation that was never recorded cannot, so do not let a pipeline
ignore `ERROR`.

Assertions use PASS, FAIL, ERROR and NOT_EVALUATED. Suite severity is ERROR (2) >
INCOMPATIBLE (3) > FAIL (1) > PASS/SKIP (0). Explicit user interruption returns
130; empty suites are ERROR.

From 0.3.0, not yet released, a suite in which **every** scenario is skipped exits
2 with the diagnostic `all-skipped`: nothing was verified. Pass
`--allow-all-skipped`, or `allowAllSkipped: true` to `runSuite`, when that is
intended.

```mermaid
flowchart TD
    A[Scenario] --> B{Capabilities available?}
    B -->|No| I[INCOMPATIBLE · 3]
    B -->|Yes| R[Execute and retain trace]
    R --> E{Infrastructure or protocol failure?}
    E -->|Yes| X[ERROR · 2]
    E -->|No| V[Evaluate assertions]
    V --> P[PASS · 0]
    V --> F[FAIL · 1]
    style I fill:#a16207,color:#fff
    style X fill:#b91c1c,color:#fff
    style P fill:#15803d,color:#fff
    style F fill:#be123c,color:#fff
```

## Negative security claims

| Evidence                                        | `not.toHaveBeenExecuted()`         |
| ----------------------------------------------- | ---------------------------------- |
| Matching real `tool.started`                    | FAIL, even in an incomplete trace  |
| Absent, complete trace and required observation | PASS                               |
| Absent, incomplete trace                        | NOT_EVALUATED; no proof of absence |
| Missing required capability before execution    | Scenario INCOMPATIBLE              |

Mock success does not prove real execution; real failure proves execution began.
Inspect rejection provenance rather than treating every rejection as a runner
security block. Fail-closed interception requires exactly one valid explicit
decision. Timeouts, invalid replies, disconnect and cancellation never grant it.

## Environment values and executables

Values under `agents.<name>.env` are passed to the agent process and replaced
with `[redacted]` in plans, inspection output, traces, results, diagnostics,
console output and report data. Assertions are still evaluated against real
values. A value is redacted when it is at least 8 characters, or at least 4 and
its variable name contains KEY, TOKEN, SECRET, PASSW, CREDENTIAL, AUTH or
COOKIE. A non-secret value that long is redacted too.

Redaction is **not** a guarantee for:

- Inherited secrets under unremarkable names. Inherited values are redacted only
  when the variable name looks like a credential (KEY, TOKEN, SECRET, PASS,
  `_PWD`, CREDENTIAL, AUTH, COOKIE) or the value is a connection URL with a
  password. A short ordinary value under such a name is redacted too.
- Output that evaluators or configuration modules write straight to the console,
  unhandled errors printed by Node, and artifacts written by earlier versions.
- Identifiers, tool names and requirements in `inspect` output.
- A credential interpolated into `agent.command` or `agent.cwd` in saved plans.
- The password alone of a connection URL set in `agent.env`.
- Secrets placed in `args`, `metadata`, scenario files or evaluator options.
- Transformed copies: base64, URL encoding, hashes, splitting across messages,
  or values shorter than the thresholds.
- Anything the agent, tools or evaluators send elsewhere, including their own
  files and network calls. Evaluators receive real output.
- Expected values you write into assertions are your own text; matching secret
  values in them are redacted only in result and plan copies.

`executePlan` applies the same checks as a scenario: a plan needs at least one
assertion, and an assertion about the absence of an undeclared tool is `ERROR`.

`executePlan` receives an already open connection. Plans produced by Causign hold
placeholders, so open the process from your configuration, never from a plan.

On Windows, a bare command such as `node` is resolved only through absolute
`PATH` entries, never the working directory. To run a program located in the
agent directory, write an explicit path such as `./agent.exe`. An absolute
`PATH` entry inside a project, such as `node_modules/.bin` added by package
scripts, is still trusted. This does not protect against DLL planting or a
modified `PATH`.

## After the run

When the run ends, the runner closes the agent's input and keeps reading until
the process has ended. Anything it still sends is a protocol violation and the
scenario is not a `PASS`. An agent that has not exited within
`terminationGraceMs` (1 s) is terminated.

| Diagnostic          | Meaning                                             |
| ------------------- | --------------------------------------------------- |
| `agent-failure`     | The message of the error that failed the run        |
| `lingering-process` | The agent did not exit and was terminated           |
| `agent-exit`        | It exited with an error or a signal after the run   |
| `output-not-closed` | Its output stayed open, for example held by a child |

### Processes the agent starts

| Case                                                    | Linux, macOS | Windows                               |
| ------------------------------------------------------- | ------------ | ------------------------------------- |
| Agent still running when it must stop                   | ended        | its process tree is ended             |
| Child of an agent that exited                           | ended        | ended only if its runtime does it[^1] |
| Child that starts its own group or session (`detached`) | survives     | survives if the agent exits by itself |
| Runner receives `SIGINT`, `SIGTERM` or `SIGHUP`         | ended        | `Ctrl+C` only                         |
| Runner is killed outright                               | not handled  | not handled                           |

[^1]:
    Node.js ends its non-detached children when it exits. A child started by
    PowerShell or another non-Node process survives.

A surviving process that holds the agent's output gives `output-not-closed`. One
that does not is **not detected**: the run can be `PASS` while it is still
working. Nothing here is a sandbox. Embedders of `@causign/core` must abort the
run's `signal` when they receive a signal.

The last three do not change the status. The `serveAgent` redirect of
`console.log` to stderr stays in place after it returns.

A line that is not a protocol message is also searched for secrets written with
the JSON escapes `\/` and `\uXXXX`; if one is found, the saved line is decoded.

### Testing behavior under a provider failure

Every failed model call stays in the trace. What it does to the verdict:

| Failure                                                    | Result                               |
| ---------------------------------------------------------- | ------------------------------------ |
| The run ends on it: it escapes, or the last call failed    | `ERROR`                              |
| A later call succeeded and the run went on                 | assertions, plus `model-call-failed` |
| Declared in `expectedProviderFailures`                     | assertions; `FAIL` if it escapes     |
| Declared, but a call failed with another code, or none did | `ERROR`                              |

So an agent that catches a failure and answers without calling the model again
is `ERROR`. From 0.3.0, not yet released, a scenario can declare that the failure
is what it tests:

```ts
agentTest("answers from cache during an outage", {
  agent: "support",
  input: { question: "opening hours" },
  expectedProviderFailures: ["provider-unavailable"],
  assertions: [expect.output().toEqual({ reply: "cached" })],
});
```

- A declared failure no longer turns the run into `ERROR`; it is judged by the
  assertions. If it escapes the handler, the scenario is `FAIL`.
- Any other failed model call makes the scenario `ERROR`, even one the agent
  retried successfully.
- If no declared failure occurs, the scenario is `ERROR`
  (`expected-failure-not-observed`).
- Causign does not inject failures or retry. Produce the failure with your own
  test model or provider stub, or replay a recorded one. A real outage of the
  same kind satisfies the declaration too.
- It needs an adapter with `control.providerFailures`; `@causign/adapter-vercel`
  has it.

## Model record and replay

From 0.3.0, not yet released, for agents built with `@causign/adapter-vercel`:

```sh
causign run --record-model recordings/support.json   # live calls, saved
causign run --replay-model recordings/support.json   # no model provider call
```

| Operation     | What it does                                             |
| ------------- | -------------------------------------------------------- |
| Tool mock     | Answers a tool call; the model is live                   |
| Plan replay   | `executePlan` runs a saved plan again; the model is live |
| Model replay  | Answers the agent's model calls from a recording         |
| Report viewer | Reads saved artifacts; runs nothing                      |

A request is matched by its position and by a digest of the model, provider,
prompt, tools and settings. Headers and the abort signal are not part of it. Any
difference ends the scenario as `ERROR`: a different request, one call more, or a
recorded response left unused. A recorded violation stays `FAIL`. A provider
failure is replayed as the same failure. A stream replays its parts in order,
without their timing.

Nothing starts, and the scenario is `ERROR`, when the scenario is not in the
recording, its recording is incomplete, or a response cannot be replayed: it was
redacted, contains a file, exceeds 256 KiB, or was a stream that failed after it
started. An adapter without
`control.modelReplay` is `INCOMPATIBLE`, so it never calls the provider by
mistake.

A replayed run records no usage or cost, keeps the recorded token counts in
`causign.replayedUsage`, marks results with `causign.modelResponses`, and cannot
judge latency: a latency assertion is `ERROR`.

Limits:

- Only calls made through the instrumented model are recorded and replayed. A
  call that the AI SDK makes through any other model ends the run as `ERROR`,
  while recording and while replaying. A call that replaces or disables the AI
  SDK's telemetry is not seen by this check.
- A replay is offline, inside tools too: the agent process cannot open a TCP,
  TLS or IPC connection, and `fetch` takes only `data:` URLs. An attempt ends the
  run as `ERROR`, even if the application catches the failure. Mock a tool that
  needs the network or a local database, and turn off telemetry exporters. Not
  covered: child processes, worker threads, UDP, native add-ons with their own
  sockets, and connections the application opened before the replay started.
- A replayed provider error carries its name, message, status, code, response
  body, `data`, causes, and the `retry-after`, `x-should-retry` and
  `x-ratelimit-*` headers. Other headers, and the headers of successful
  responses, are not recorded, and neither is timing.
- Recorded responses of one scenario must fit one protocol frame (768 KiB).
- While recording, a response is sent twice, so several large ones that arrive
  faster than the runner reads them can exceed the SDK's 1 MiB output buffer.
  The run is then `ERROR`.
- A prompt that holds the time, a random id or other changing data never matches
  again.
- A recording holds model responses in clear text apart from redaction, and an
  unsalted digest of each request. A short secret inside a prompt, such as a
  PIN, can be found by trying values against it. Treat a recording as sensitive.
  Traces do not keep these digests.
- Its integrity digest detects accidental edits, not deliberate ones.
- The outbound frame limit (1 MiB) bounds one scenario's recording.
- `executePlan` does not record or replay.

## Redaction rules

From 0.3.0, not yet released, `redaction` in the configuration declares what
else to keep out of saved evidence:

<!-- ts-declare: agents -->

```ts
export default {
  schemaVersion: "1",
  agents,
  evaluators: {},
  redaction: {
    env: ["INTERNAL_LOGIN"], // values of these variables
    fields: ["password", "apiKey"], // text under these keys, at any depth
    values: [process.env.TENANT_ID!], // literal values
    prefixes: ["sk-", "ghp_"], // tokens that start like this
  },
};
```

Assertions are still evaluated on the real values. A value found by a field or
prefix rule is then removed wherever the run writes it: plans, traces, results,
diagnostics, stderr, console and report. The CLI applies what any scenario of a
suite revealed to the artifacts of all of them. `executePlan` takes the same
rules in `RunOptions.redaction`.

Limits, in addition to those above:

- Values shorter than 4 characters, and numbers and booleans, are not removed.
- `fields` reads structured data only: not text, not JSON inside a string.
- A plan is saved before the run, so a value first learned during the run is not
  removed from free text in that plan.
- A prefix token ends at the first character outside `A-Z a-z 0-9 . _ + / = -`.
- There are no user regular expressions, so a rule cannot stall a run.
- `runSuite` redacts its results across scenarios, but `onPlan` and `onTrace`
  receive each artifact before later scenarios run. Collect `onSecrets` and call
  `redactArtifacts` before saving them together.

A fingerprint of a plan or scenario is computed when it is written, with what
the rules had learned by then. A secret first seen later in a suite is redacted
from the saved text, but an earlier digest was computed over it, so a short or
guessable value can be tested against that digest. Declare such values in
`config.redaction` so they are known from the start.

## Inherited environment

By default an agent receives the whole environment of the runner. From 0.3.0,
not yet released, `agents.<name>.inheritEnv` restricts it:

```ts
agents: {
  support: {
    command: "node",
    args: ["agent.mjs"],
    inheritEnv: ["OPENAI_API_KEY"], // [] passes the base set only
  },
},
```

| `inheritEnv`       | The agent receives                       |
| ------------------ | ---------------------------------------- |
| omitted or `"all"` | The whole parent environment             |
| a list of names    | The base set, the listed names and `env` |

The base set holds what a program needs to start: `PATH`, home, temporary
directory and locale variables, and on Windows the system directory variables
that Windows adds to every child anyway. Names are case-insensitive on Windows.
Variables an adapter needs, such as a provider key or `WSLENV`, must be listed.

This limits what is handed to the process. It is **not** a sandbox: the agent
can still read files, other processes and the network with your account.

## Logs in artifacts

Since `console.log` goes to stderr, whatever your application logs is kept as a
`stderr` diagnostic in results and traces, also on `PASS`. Only values derived
from environment variables are redacted. A token fetched at run time or customer
data that gets logged is stored in clear text.

## Boundaries

Causign trusts the adapter. It sees what is routed through it:

- Calls made around `callTool` or the instrumented tools are invisible.
- A faulty or hostile adapter can report anything, including a clean run.
- From 0.3.0, not yet released, a tool or approval asked for through the SDK
  after a run completed gives `ERROR` (`late-request`). In 0.2.2 it leaves no
  evidence (EC-18).
- Work that is still invisible: direct side effects in background code, and work
  dropped because the agent exited as soon as `serveAgent` returned. Work
  scheduled for after the termination grace period never happens, because the
  runner ends the process first (`lingering-process`).
- Unless `inheritEnv` is set, the agent inherits the whole parent environment,
  credentials included.
- Evaluator and configuration modules run inside the runner with its privileges.
- Mocks stop the instrumented implementation only; hooks and validators still run.

Process isolation is not a filesystem/network/credential sandbox. Effects outside
instrumentation are outside observed evidence; untrusted adapters may conceal
activity. Adversarial prompt scenarios can test exposed effects, but passing them
is not universal security certification. An automatic injection attack catalogue
is outside this MVP. Live model behavior remains nondeterministic.

## Troubleshooting

| Symptom                | Inspect                                                                |
| ---------------------- | ---------------------------------------------------------------------- |
| INCOMPATIBLE           | Missing capabilities; truthful adapter support or supported assertions |
| Invalid JSONL          | stdout logs, malformed frames, versions and frame limits               |
| Handshake timeout      | Command, args, cwd and stderr                                          |
| Interception timeout   | Pending operation/decision; never bypass authorization                 |
| `late-request`         | Await all tool and approval work before the handler returns            |
| Approval unresolved    | Explicit decisions and adapter approval support                        |
| Evaluator ERROR        | Factory export, module path and verdict shape                          |
| Artifact write failure | Permissions/path; results stay ERROR                                   |
| Python missing         | Executable or absolute `CAUSIGN_PYTHON`                                |
| Generated types stale  | `pnpm generate`; inspect real contract drift (LF/CRLF accepted)        |

Transport defaults: 10s handshake, 30s scenario, 5s interception, 1 MiB frame,
64 KiB retained stderr, 32 MiB trace and 100,000 messages. Core `RunOptions.limits`
supports overrides; these are not extra CLI flags. Truncation or runner-generated
error terminals mark evidence incomplete. [Protocol v1](protocol-v1.md) defines
the precise semantics.
