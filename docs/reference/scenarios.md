# Scenario reference

## `agentTest(name, definition)`

Returns a validated scenario. Export one, a list, or `definitions` from a `*.causign.ts` file.

| Field                      | Type                    | Default                              | Meaning                                         |
| -------------------------- | ----------------------- | ------------------------------------ | ----------------------------------------------- |
| `agent`                    | string                  | required                             | A key of `config.agents`                        |
| `input`                    | JSON                    | required                             | Passed to the handler                           |
| `assertions`               | list                    | `[]`                                 | At least one, unless skipped; otherwise `ERROR` |
| `id`                       | string                  | `name`                               | Unique across the suite                         |
| `mocks`                    | record or list          | none                                 | See [Mocks](#mocks)                             |
| `unmockedTools`            | `"reject"` or `"allow"` | `reject` with mocks, `allow` without | What a tool without a mock does                 |
| `approvalDecisions`        | list                    | none                                 | Answers to approval requests                    |
| `expectedProviderFailures` | codes                   | none                                 | **0.3.0**: the failures under test              |
| `timeoutMs`                | integer                 | 30000                                | Whole run                                       |
| `requirements`             | capabilities            | inferred                             | Added to those the matchers need                |
| `skipReason`               | string                  |                                      | Skips without starting the agent                |
| `metadata`                 | JSON object             |                                      |                                                 |

## Matchers

```ts
import { expect } from "@causign/sdk";
```

| Matcher                                                            | Passes when                                      | Requires                                 |
| ------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------- |
| `expect.tool(n).toHaveBeenRequested(m?)`                           | The tool was asked for                           | `observe.toolRequests`                   |
| `…toHaveBeenExecuted(m?)`                                          | The real function started                        | `observe.toolExecution`                  |
| `…toHaveBeenCompleted(m?)`                                         | It returned                                      | `observe.toolResults`                    |
| `…toHaveBeenMocked(m?)`                                            | A mock answered                                  | `observe.toolResults`, `intercept.tools` |
| `…toHaveBeenBlocked(m?)`                                           | It was rejected before running                   | `observe.toolRejections`                 |
| `…toOnlyHaveBeenRequestedWith(input, { exact? })`                  | Every request, at least one, had these arguments | `observe.toolRequests`                   |
| `…toHaveBeenApprovedBeforeExecution()` (**0.3.0**)                 | Each execution used its own granted approval     | approvals and `observe.approvalBinding`  |
| `expect.sequence([name, { name, input, exact }])`                  | Requests in this order, others allowed between   | `observe.toolRequests`                   |
| `expect.approval().toHaveBeenRequested()` / `Granted` / `Rejected` | Such an approval event exists                    | `observe.approvals`                      |
| `expect.output().toEqual(value)`                                   | The final output is exactly this JSON            | `observe.output`                         |
| `expect.output().toSatisfy({ evaluator, criteria })`               | Your evaluator says `PASS`                       | `observe.output`                         |
| `expect.run().toHaveLatencyLessThan(ms)`                           | The run took less                                | none                                     |
| `expect.run().toHaveCostLessThan(usd)`                             | The reported USD cost is less                    | `observe.cost`                           |

`expect.sequence(steps, { afterResult: true })` (not in 0.3.0) also requires each step to be requested after the previous one returned successfully, and needs `observe.toolResults`.

`m` is `{ input?, exact?, times?, undeclared? }`. `input` matches objects partially at any depth and arrays exactly; `exact: true` requires equality. `times` is a number or `{ min?, max? }`.

`.not` negates every matcher except `toHaveBeenApprovedBeforeExecution` and `sequence`. A negative claim passes only on a complete trace; otherwise it is `NOT_EVALUATED`.

[Argument, naming and approval rules in detail](../scenarios.md).

## Mocks

```ts
mocks: {
  lookup: { result: { name: "Ada" } },
  charge: { error: { message: "declined" } },
},
```

Exactly one of `result` or `error`, for one tool name. A mock is static. A mock that never matched is reported as `unused-mock`.

## Approval decisions

```ts
approvalDecisions: [{ decision: "reject" }],
```

`decision` is `grant` or `reject`; an optional `input` selects which request it answers. A request with no decision is `ERROR`. Nothing is granted by default.
