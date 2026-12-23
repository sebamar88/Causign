# Scenarios, mocks and evaluations

## Declarative SDK

```ts
import { agentTest, expect } from "@causign/sdk";

export default agentTest("lookup returns fixture", {
  id: "lookup-fixture",
  agent: "support",
  input: { customerId: "fake" },
  mocks: { lookup: { result: { customer: "Ada" } } },
  timeoutMs: 5000,
  assertions: [
    expect.tool("lookup").toHaveBeenRequested(),
    expect.tool("lookup").toHaveBeenMocked(),
    expect.tool("lookup").not.toHaveBeenExecuted(),
    expect.output().toEqual({ customer: "Ada" }),
  ],
});
```

Save as `lookup.causign.ts`. The configured agent must call `lookup` and return
its result. `agentTest` fills schema version, name, ID, mock list and assertion
IDs. Default ID is the name; scenario IDs are unique across discovery. Default
timeout is 30s. Inputs are plain JSON-compatible data: no functions, getters,
class instances, cycles or sparse arrays.

Export one default scenario, a default list, or a named `definitions` array.
`createScenarioCollector()` provides explicit validated registration through
`collector.add(scenario)` and snapshot `collector.definitions`. Empty collections
are ERROR; there is no ambient global registration. Direct declarative objects
follow [the scenario schema](../packages/protocol/schemas/scenario.schema.json).

## Matchers

| Expression                                           | Required evidence                            |
| ---------------------------------------------------- | -------------------------------------------- |
| `expect.tool(name).toHaveBeenRequested()`            | Tool intent                                  |
| `.toHaveBeenExecuted()`                              | Real execution started                       |
| `.toHaveBeenCompleted()`                             | Successful real completion                   |
| `.toHaveBeenMocked()`                                | A mock answered, with a result or an error   |
| `.toHaveBeenBlocked()`                               | Rejection before execution                   |
| `.toOnlyHaveBeenRequestedWith(input)`                | Every request, and at least one, had these   |
| `.toHaveBeenApprovedBeforeExecution()`               | Each execution used its own granted approval |
| `expect.sequence([name, { name, input }])`           | Requests in this order                       |
| `expect.approval().toHaveBeenRequested()`            | Approval request                             |
| `.toHaveBeenGranted()` / `.toHaveBeenRejected()`     | Approval resolution                          |
| `expect.output().toEqual(value)`                     | Exact JSON output equality                   |
| `expect.output().toSatisfy({ evaluator, criteria })` | Configured evaluator verdict                 |
| `expect.run().toHaveLatencyLessThan(ms)`             | Runner execution latency                     |
| `expect.run().toHaveCostLessThan(amount)`            | Explicit final USD cost                      |

Use `.not` to negate: `expect.tool('refund').not.toHaveBeenExecuted()`.
`.toHaveBeenApprovedBeforeExecution()` and `expect.sequence` cannot be negated.
Capabilities are inferred from matchers and mocks; `requirements` adds explicit
ones. A real failure proves execution but not successful completion. Missing
capabilities produce INCOMPATIBLE before execution, not assertion FAIL.

A scenario needs at least one assertion; without one it is `ERROR`, unless it has
a `skipReason`.

### Arguments and counts

The five lifecycle matchers accept `{ input, exact, times }`:

```ts
const refund = expect.tool("refund");
refund.toHaveBeenRequested({ input: { customer: { id: "c-1" } } }); // partial
refund.toHaveBeenExecuted({ input: { amount: 20 }, exact: true });
refund.toHaveBeenRequested({ times: 1 });
expect.tool("search").toHaveBeenRequested({ times: { max: 5 } });
refund.not.toHaveBeenRequested({ input: { currency: "BTC" } });
refund.toOnlyHaveBeenRequestedWith({ currency: "USD" });
expect.sequence(["lookup", { name: "refund", input: { amount: 20 } }]);
```

- Partial matching applies to objects at any depth. Arrays need the same length
  and order. There is no pattern, range or "any of" syntax; use an evaluator.
- Arguments are those of the **request**. Executed, completed, mocked and blocked
  matchers apply the constraint to the request of the same operation. For the
  Vercel adapter, an accepted call shows the arguments after the AI SDK parsed
  them (schema defaults and transforms applied); a rejected call shows what the
  model sent.
- Arguments are compared as recorded, that is after `JSON.stringify` rules.
  Arguments that could not be recorded make the claim `NOT_EVALUATED`.
- An invalid request stays in the record when a retry succeeds.
  `toHaveBeenCompleted({ input })` ignores it;
  `toOnlyHaveBeenRequestedWith` and `not.toHaveBeenBlocked()` do not.
- `sequence` allows other requests in between. It compares the order of the
  requests only: two calls made in the same model turn pass, although the second
  could not use the result of the first.

Not in 0.3.0: with `afterResult`, each step must be requested after the previous
one returned successfully, from the real tool or a mock. A failed or rejected call
does not count, and the last step only has to be requested. It also requires
`observe.toolResults`.

```ts
expect.sequence(["lookup", "refund"], { afterResult: true });
```

This proves that the result was available, not that the agent used it.

### Unknown tool names

When the adapter declares its tools (the Vercel adapter does; with `serveAgent`
pass `{ tools: [...] }`), an assertion that would pass for a name the agent does
not have, such as a typo in `not.toHaveBeenExecuted`, makes the scenario
`ERROR`. To forbid a name a model might invent, say so:
`expect.tool("drop_database").not.toHaveBeenRequested({ undeclared: true })`.
**Adapters that declare no tools cannot be checked**; a typo passes there.

`times` needs a minimum above zero or a maximum; `{ min: 0 }` alone could never
fail and is rejected.

### Approval bound to a tool call

Not in 0.2.2: `toHaveBeenApprovedBeforeExecution()` and
`context.requestToolApproval` first ship in 0.3.0.

`expect.approval()` matchers are not tied to a particular tool or argument:
"approval was granted" does not prove that this refund was the thing approved.
To say that, the agent asks for an approval for one call and passes it to that
call (see [Connecting an agent](adapters.md#approval-for-one-tool-call)):

```ts
expect.tool("refund").toHaveBeenApprovedBeforeExecution();
```

An execution is a call that started or that a mock answered. A rejected request
is not an execution. The assertion passes when there is at least one execution,
and every execution:

1. was requested with an approval of the same run;
2. whose approval was requested for the same tool name;
3. with arguments structurally equal to those of the request;
4. was granted before the tool request;
5. and was not used by an earlier execution.

Otherwise it is `FAIL`, and the reason names the broken rule. With no execution
it is `FAIL`: use `not.toHaveBeenExecuted()` for the rejection path. If the
arguments on either side could not be recorded, the result is `ERROR`, never
`PASS`. On an incomplete trace with no broken rule it is `NOT_EVALUATED`. The
matcher cannot be negated.

It requires `observe.approvals`, `observe.approvalBinding`,
`observe.toolRequests`, `observe.toolExecution` and `observe.toolResults`. An
adapter without them, such as the Vercel adapter, makes the scenario
`INCOMPATIBLE`.

Limits:

- Causign observes; it does not stop a tool from running. The SDK records a call
  made with a rejected approval, and the assertion fails.
- The adapter is trusted. It can record a link that its code did not enforce.
- Calls outside `callTool` are invisible.
- Arguments are compared as recorded: two values with the same JSON are the same
  to Causign.
- One approval covers one call. There is no expiry or revocation.

## Mocks and approvals

```ts
mocks: {
  lookup: { result: { customer: 'Ada' } },
  unavailable: { error: { message: 'Fixture outage' } },
},
approvalDecisions: [{ decision: 'reject' }],
```

Each static mock has exactly one result or error and targets an exact tool name.
Duplicate names are invalid. The mock bypasses the real implementation; callback
mocks are outside this MVP. Approvals require explicit decisions; unresolved
approvals become ERROR and never grant by default. Mocking is not business
approval. The schema defines optional decision selectors.
`skipReason` skips without spawning an adapter. `metadata` accepts JSON values.

## Unmocked tools

| `unmockedTools`                                       | Behavior for a tool call that has no mock                                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `reject` (default when the scenario declares mocks)   | The tool does not run. The agent receives an error. The scenario fails with `contract:unmocked-tool` |
| `allow` (default when the scenario declares no mocks) | The real tool runs                                                                                   |

```ts
agentTest("refund is never real", {
  agent: "support",
  input: { customerId: "fake" },
  unmockedTools: "reject", // required to protect a scenario without mocks
  assertions: [expect.tool("refund").not.toHaveBeenExecuted()],
});
```

A mistyped mock name therefore blocks the real call instead of running it. When
the runner blocks a call, the scenario cannot pass, even if the agent catches the
error. To let selected real tools run next to mocks you must currently set
`unmockedTools: "allow"`, which lets **every** unmocked tool run. A mock that
never matched is reported as an `unused-mock` diagnostic; it does not fail the
scenario.

Not every unmocked request is a contract failure. A request that never would
have run, such as an unknown tool name or invalid arguments reported by the
Vercel adapter, or an agent's own `rejectTool` policy, does not fail the
scenario by itself. Assert on the tool name if the attempt matters:
`expect.tool(name).not.toHaveBeenRequested()`.

`reject` needs an adapter with the `intercept.all` capability (the SDK bridge and
Vercel adapter from this version). Other adapters report `INCOMPATIBLE` and do
not run.

> **Only the tool's execution is controlled.** The runner can block what is routed
> through `callTool` (for the Vercel adapter, a tool's `execute`). Other code you
> attach to a tool still runs, including AI SDK `onInputStart`, `onInputDelta` and
> `onInputAvailable` hooks and schema validators or transforms. Keep them free of
> side effects. A mock-free scenario without `reject`, an uninstrumented
> function, or an adapter that does not honor the protocol can also cause real
> effects.

## Semantic evaluators

Causign has no built-in judgement of meaning or factual accuracy. An evaluator is
your own module; it may call a rules engine, compare with data you computed
deterministically, or call a model you configure. Its verdict is only as good as
that code. Test it against answers you know to be wrong before relying on it. The
[marketing analytics example](../examples/marketing-analytics) shows an
evaluator that compares an answer with a deterministic engine, and what it did
not catch. A failing or throwing evaluator gives `ERROR`, never `PASS`.

Register `citations: { module: './citations-evaluator.mjs' }` under config's
`evaluators`, then assert:

```ts
expect
  .output()
  .toSatisfy({ evaluator: "citations", criteria: "Include citation IDs" });
```

```js
// citations-evaluator.mjs
export function createEvaluator(options) {
  return {
    async evaluate(output, criteria) {
      const pass =
        Array.isArray(output?.citations) && output.citations.length > 0;
      return {
        status: pass ? "PASS" : "FAIL",
        explanation: pass ? "Citation IDs present" : "No citation IDs",
      };
    },
  };
}
```

Factories receive configured JSON options or null. Verdicts require PASS/FAIL/ERROR
and explanation; a finite numeric score is optional. Modules resolve from config
and load only during run. Exceptions/malformed verdicts become ERROR. Evidence
includes evaluator identity, config hash and configured provider/model metadata.
Scores are not confidence probabilities.

Latency covers `run.start` to terminal, including interception waits, excluding
negotiation, evaluator work and reporting. Tokens alone do not establish cost.
