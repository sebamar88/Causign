# Architecture and protocol review

Baseline: `main` at `665ff19`, 2026-12-02. Finding details are in [FINDINGS.md](FINDINGS.md). "Reviewer" means an independent reviewer reported it and the coordinator did not re-run it.

## Boundaries

Dependencies point one way: `protocol` ← `core`, `sdk`, `runtime` ← adapters and `cli`. The reviewer found no cycles and no deep imports across packages. `pnpm check:generated` passes: generated types match the schemas.

| Owner             | State                                                                  |
| ----------------- | ---------------------------------------------------------------------- |
| `ProtocolSession` | Lifecycle of runs and operations; shared by runner and bridges         |
| `core/execute`    | Deadlines, process connection, trace, result status                    |
| `sdk/bridge`      | Which calls are recorded; whether a handler's end is a trustworthy one |
| Adapter           | The truth of every reported fact                                       |

## Strengths

- One state machine validates every side. It applies a message to a copy, so a rejected frame cannot change state.
- Evaluation is three-valued. Absence in an incomplete trace never proves a negative claim.
- A recorded tool or approval violation stays `FAIL` through a later crash, outage or timeout.
- The Vercel adapter ends a run as `ERROR` when it cannot account for a tool call, a stream or a model call.
- Capabilities are negotiated; a missing one is `INCOMPATIBLE` before `run.start`.

## Weaknesses

| Finding | Weakness                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| V3-01   | The rules that make a `PASS` meaningful live in scenario preparation, not in plan execution. `executePlan` skips two of them    |
| AUD-01  | The protocol has no relation between an approval and an operation                                                               |
| V3-02   | "The run ended" and "the evidence stream ended" are treated as the same moment, but only the grace timer separates them         |
| AUD-02  | The bridge discards a late call instead of reporting it                                                                         |
| V3-08   | Plans, traces and results gained fields while `schemaVersion` stayed `"1"`; schemas are closed, results omit the runner version |

## Smaller structural debt

None of these needs its own work item. Fix each when the surrounding code changes.

- `negotiate()` in `protocol/src/capabilities.ts:58` branches on the adapter name `causign-vercel`; the SDK repeats the check. Protocol rules depend on a self-reported string.
- The assertion-to-capability table exists in `core/src/compile.ts`, `core/src/assertions/evaluate.ts` and `sdk/src/dsl.ts`. `canonical()` exists twice.
- `executeConfigured` enforces merged limits but sends `plan.limits` in `run.start` (`execute.ts:437`). Reviewer reproduction, re-run by the coordinator: a runner override of 5000 ms still ended with the adapter's 300 ms timeout. `runScenario` is unaffected.
- `run.cancel` and `control.cancel` are defined and advertised; the runner never sends `run.cancel` and goes straight to closing the process.
- `core` and `runtime` each have their own process spawn and cleanup, with different tree handling (V3-12).
- Adapter version strings are written by hand in three sources; a test keeps them equal to the package version.

## What approval binding needs

Assertion-level changes alone cannot solve AUD-01: the recorded facts do not say which action an approval was for. Receive order can show that an approval came first, not that it covered the action. A correct solution needs all of:

1. A protocol field linking an approval to a tool operation, or an approval request that names the tool and arguments and is consumed by exactly one operation.
2. A capability, so an adapter that cannot link them makes the assertion `INCOMPATIBLE`.
3. An SDK shape in which the link is created by code structure (for example a call that requests approval and then executes that same operation), not by matching names afterwards.
4. Rules for rejection, reuse, argument differences and concurrent operations.

A first shape, proposed by the second-opinion review: the runner or SDK issues a single-use grant for a reserved call (call id, tool name, argument snapshot) that is consumed when execution starts, so replay can rebuild consumption from accepted event order. The `metadata` object of `approval.requested` can carry a trial version without a schema change.

Because the schemas are closed, any new field is rejected by older peers. It must be gated behind the capability and shipped with a version rule (V3-08). Design this before writing code.

## Not reviewed

Mutation or property-based testing of the state machine, POSIX process-group behavior, and the report viewer's internal design.
