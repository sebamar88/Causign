# Adapter reference

## `serveAgent(handler, options?)`

```ts
import { serveAgent } from "@causign/sdk";

await serveAgent(async (input, context) => ({ echo: input }), {
  tools: ["lookup"],
});
```

`handler(input, context)` returns JSON. A thrown error is the agent failing (`FAIL`). Options: `tools` (declared names, so assertions on unknown names are rejected), `name`, `version`, `approval` and `controlApprovals` for a local approver, `observations`, `maxBufferedOutputBytes` (default 1 MiB), and `input`/`output`/`diagnostics` streams.

stdout carries the protocol. `console.log` is redirected to stderr while serving.

## `AgentContext`

| Member                                                                    | Does                                                                                |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `signal`                                                                  | Aborts when the run is cancelled; honour it                                         |
| `callTool(name, input, execute, { approval? })`                           | Reports the request, waits for the runner, runs `execute` unless mocked or rejected |
| `rejectTool(name, input, { source, reason })`                             | Records your own policy rejection and throws                                        |
| `declineTool(name, input, reason)`                                        | Records a request that will never run (adapters)                                    |
| `requestApproval(input)`                                                  | Asks for a decision; returns `"grant"` or `"reject"`                                |
| `requestToolApproval(name, input)` (**0.3.0**)                            | Approval for one call; pass the result to `callTool`                                |
| `message`, `modelStarted`, `modelCompleted`, `modelFailed`, `reportUsage` | Optional evidence about model activity                                              |
| `diagnostic(text)`                                                        | A note on the result                                                                |
| `unobservable(reason)`                                                    | Ends the run as `ERROR`: something happened that was not recorded                   |
| `models`, `expectedProviderFailures` (**0.3.0**)                          | What the runner asked for (adapters)                                                |

`instrument(context, name, fn)` wraps a function so that calling it goes through `callTool`.

## Provider failures

`providerFailure(error)` wraps an error of a model or provider call so that the run reads `ERROR`, not `FAIL`. `InfrastructureError(code, message)` does the same with a chosen code. Use them only around provider calls.

## `createVercelHandler(options, run)`

From `@causign/adapter-vercel`, with `vercelBridgeOptions`. `options` is `{ model, tools? }`; `run` receives `{ input, model, tools, signal, context, onStepEnd }` and returns your output. Use the received `model` and `tools`. Model calls are expected one after another. [Rules and limits](../adapters.md#keep-your-own-agent-code); [tutorial](../tutorials/04-vercel-agent.md).

## Capabilities

An adapter declares what it can observe and control. A scenario that needs more is `INCOMPATIBLE` and nothing runs.

`observe.output` `observe.messages` `observe.modelCalls` `observe.usage` `observe.cost` `observe.toolRequests` `observe.toolExecution` `observe.toolResults` `observe.toolRejections` `observe.approvals` `observe.approvalBinding` `control.cancel` `control.approvals` `control.modelReplay` `control.providerFailures` `intercept.tools` `intercept.all`

## Plugins (preview)

`@causign/runtime` defines the discovery and execution plugin interfaces: a `RuntimePlugin` is `{ id, apiVersion: "1", discoverers, adapters }`. A `Discoverer` returns candidates from files or a service; an `ExecutionAdapter` implements `supports`, `probe` and `createLaunch`, which returns the agent to start. See [discovery and plugins](../agent-discovery.md) and the [types](../../packages/runtime/src/types.ts). Execution through plugins is limited to output-only mode.

## Other languages

Implement [`causign/1`](../protocol-v1.md) and check it against [adapter conformance](../adapter-conformance.md). [Integrate any system](../tutorials/12-any-system.md) shows one in Python; there is no Python SDK.
