# Connecting an agent

## JS/TS bridge

```js
// support-agent.mjs
import { serveAgent } from "@causign/sdk";

await serveAgent(
  async (input, context) => {
    return context.callTool("lookup", input, async () => ({
      customer: "Local fixture",
    }));
  },
  { tools: ["lookup"] },
);
```

List in `tools` every tool the agent can request. Without it, a misspelled name
in an assertion such as `not.toHaveBeenExecuted` passes unnoticed.

Configure Node to run this file and use [the lookup scenario](scenarios.md).
The static mock replaces the implementation. Put side effects inside the
implementation, not before `callTool`; use `context.signal` for cooperative
cancellation. stdout is protocol only; diagnostic logs belong on stderr.

Await every tool and approval before the handler returns. From 0.3.0, not yet
released, asking for one after the run completed ends it as `ERROR`
(`late-request`); nothing is executed.

The bridge provides output, tool evidence, interception, approval observation/
control and cancellation for custom handlers. Message, model-call and usage
observation require explicit opt-in and truthful instrumentation. Consult SDK
`AgentContext`/`BridgeOptions` types rather than inventing event APIs.

### Approval for one tool call

Not in 0.2.2: `requestToolApproval` and the `approval` option of `callTool` first
ship in 0.3.0.

To let a scenario assert
[`toHaveBeenApprovedBeforeExecution()`](scenarios.md#approval-bound-to-a-tool-call),
ask for an approval for one call and pass it to that call. Asking and executing
may be separate steps:

```ts
import { serveAgent } from "@causign/sdk";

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

The approval is returned for a rejection too, and the SDK does not block a call
made with it: the call is recorded and the assertion fails. Request the approval
with the same tool name and arguments as the call. One approval covers one call.
`callTool` ends the run as `ERROR` when given an approval that
`requestToolApproval` did not return in this run. `requestApproval(input)` is
unchanged and is not tied to a tool.

## Vercel AI SDK

<!-- ts-declare: model tools -->

```ts
import { serveAgent } from "@causign/sdk";
import {
  createVercelAdapter,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";

await serveAgent(
  createVercelAdapter({
    model,
    tools,
    instructions: "Help the user",
    maxSteps: 20,
  }),
  vercelBridgeOptions,
);
```

`model` and `tools` belong to your application. Supported: `ai`
`>=7.0.100 <7.1.0` (7.0.100, 7.0.127, 7.0.150 and 7.0.187 pass the adapter and
acceptance tests with mock models; 7.0.0 and 7.0.50 fail two of them). Input accepts either
`{ prompt: 'hello' }` or nonempty user/assistant text `messages`. Output is
`{ text: string }`. Always use `vercelBridgeOptions`.

### Keep your own agent code

`createVercelAdapter` builds its own `ToolLoopAgent`. To test the calls your
application really makes, with its settings and output shape, use
`createVercelHandler`:

<!-- ts-declare: model tools -->

```ts
import { generateText, isStepCount } from "ai";
import { serveAgent } from "@causign/sdk";
import {
  createVercelHandler,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";

await serveAgent(
  createVercelHandler(
    { model, tools },
    async ({ input, model, tools, signal, onStepEnd }) => {
      const result = await generateText({
        model, // the instrumented ones, not your originals
        tools,
        prompt: (input as { question: string }).question,
        temperature: 0.2,
        stopWhen: isStepCount(5),
        abortSignal: signal,
        onStepEnd,
      });
      return { answer: result.text };
    },
  ),
  vercelBridgeOptions,
);
```

`streamText` works too; consume the stream before returning. Rules:

- Pass `onStepEnd`; without it a request with invalid arguments reads `ERROR`
  instead of being recorded as rejected.
- Use the `model` and `tools` passed to your function. A call that is neither run
  through them nor reported invalid ends in `ERROR`, and so does an extra tool
  of your own.
- A tool your own code calls directly, outside a model request, is not
  observed at all. If the instrumented model is never called, or
  a stream is left unfinished, the result is `ERROR`.
- One model per handler, and model calls one after another. Concurrent calls that
  both request tools end in `ERROR`.
- If the last model call failed, the result is `ERROR` even when your code
  recovered with a fallback answer, unless the scenario declares that failure in
  `expectedProviderFailures`. Retries that succeed are fine.

| Supported                                        | Not supported                     |
| ------------------------------------------------ | --------------------------------- |
| `generateText`, `streamText`, your call settings | Cost estimation                   |
| Messages (quickstart only), model calls, usage   | Native approvals                  |
| Tool intent, execution, result, rejection        | Embedding and image models        |
| Tool interception and cooperative cancellation   | Scripting model responses         |
| Record and replay of model responses             | Replaying files or failed streams |

Tools need local execute functions and JSON values. Provider/declaration-only
tools, `needsApproval`, async generators and async iterable results are
unsupported. Cancellation cannot stop functions that ignore the signal.
Read [the compatibility reference](../packages/adapter-vercel/README.md).

## When the agent fails

An exception from a handler is a failure of the agent: `FAIL`. When the run could
not be judged, report it, and the result is `ERROR`:

<!-- ts-fragment -->

```ts
import { providerFailure } from "@causign/sdk";

try {
  return await callMyModel(input);
} catch (error) {
  throw providerFailure(error); // only around model or provider calls
}
```

The Vercel adapter does this for model calls. Codes: `provider-unavailable`,
`provider-rate-limited`, `provider-authentication`, `provider-timeout`,
`provider-error`. Anything thrown out of a tool run through `callTool` stays
behavior (`FAIL`), whatever it is labelled. See
[status semantics](results-and-security.md#status-semantics).

## Logs

`serveAgent` keeps stdout for the protocol and sends `console.log` and other
`process.stdout` writes to stderr. Two cases remain: output printed **before**
`serveAgent` is called (including by imports), and writes that bypass
`process.stdout` (file descriptor 1, child processes with inherited stdio). Both
end in `ERROR`; the first line printed is shown.

## Tool values and evidence

`callTool` passes inputs to your implementation unchanged and returns or throws
exactly what it did. The trace stores a JSON copy using `JSON.stringify` rules:
`undefined` properties are dropped, dates become strings, `Map` and `Set` become
`{}`, and non-finite numbers become `null`. A value that cannot be recorded
(cyclic, `BigInt`, own enumerable getters, nested more than 100 levels, or too
large) is stored as `{ "causign.unrecorded": "reason" }`. As with any
`JSON.stringify`, `toJSON` methods and the getters they read **do run** while the
copy is made; if yours change the object, the agent sees the change. Error
messages longer than 4096 characters are replaced by a note, not shortened. The
final run output and approval inputs must still be plain JSON. If a tool or
approval request cannot be recorded at all, the scenario ends in `ERROR`.

**Upgrade packages together.** `@causign/adapter-vercel` 0.1.1 does not report
rejected tool requests. A newer SDK refuses its bridge options, and a newer
runner reports `INCOMPATIBLE` for scenarios that need tool-request evidence from
it. With 0.1.1 of the runner, SDK **and** adapter, nothing can detect this:
"never requested" assertions can pass falsely. A newer adapter with an older SDK
refuses to run. A 0.1.1 runner with a newer adapter reports `ERROR` if the model
makes an invalid call to a mocked tool.

Adapter authors: report a request that will never execute with
`context.declineTool(name, input, reason)`. End the run with
`context.unobservable(reason)` when something happened that you cannot see; the
scenario becomes `ERROR`. The Vercel adapter does both: invalid arguments
(`invalid-arguments:`), unregistered names (`unknown-tool:`) and calls the AI
SDK skipped (`not-executed:`) appear as requested then rejected, and
provider-executed tools end in `ERROR`.

## Other languages

An adapter consumes UTF-8 JSONL on stdin and emits one object per stdout line.
No JS SDK is required. stderr is diagnostics.

```mermaid
sequenceDiagram
    participant R as Runner
    participant A as Adapter
    R->>A: hello
    A->>R: adapter.ready (versions + capabilities)
    R->>A: configure
    A->>R: adapter.configured
    R->>A: run.start
    A->>R: run.started
    A->>R: tool.requested
    R->>A: tool.mock / tool.proceed / tool.reject
    A->>R: tool outcome
    A->>R: exactly one run terminal
```

[Integrate any system](tutorials/12-any-system.md) builds an adapter step by step.
Start from [its Python example](../examples/python/causign_adapter.py), then implement [protocol v1](protocol-v1.md) and run [conformance checks](adapter-conformance.md).
The example is a starting point, not a general production adapter.
Message IDs are unique; operation IDs are scoped to run. Correlations reference
the triggering message. No explicit decision means no intercepted execution,
including on timeout/disconnect. One process runs per scenario; framework names
never imply capability support.
