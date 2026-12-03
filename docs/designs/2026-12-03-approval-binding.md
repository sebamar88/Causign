# Approvals bound to one tool call

Status: **approved by the owner on 2026-12-03.** Target: 0.3.0. Covers AUD-01 and V3-08.

## Intent

A scenario should be able to say "this refund ran only with an approval for this
refund". Today `approval.toHaveBeenGranted()` passes when `read_report` was
approved and `transferFunds` ran, when the tool ran before anyone was asked, and
when the approval was rejected and the agent acted anyway.

## Goals

- One assertion that fails in each of those three cases.
- Asking and executing may be separate steps.
- The verdict comes from the recorded trace, so a replayed plan and a
  non-JavaScript adapter get the same rules.
- Older and newer versions either work together or say `INCOMPATIBLE`.
- A written rule for adding fields, and a record of which version produced an
  artifact.

## Non-goals

- Stopping a tool from running. Causign observes; it is not an authorization
  layer.
- Guarantees about calls that do not go through `callTool`.
- Expiry, revocation, or one approval for several calls.
- Native approval in the Vercel AI SDK. That adapter does not observe approvals,
  so the new assertion is `INCOMPATIBLE` with it.
- Choosing approval decisions by tool name. `approvalDecisions` keeps selecting
  by input.

Anti-goal: inferring the link from names or timing. A `PASS` that rests on a
guess is the defect this removes.

## Approaches

| Approach                              | Trade-off                                                             | Verdict    |
| ------------------------------------- | --------------------------------------------------------------------- | ---------- |
| A. Approve inside `callTool`          | Hard to misuse; cannot express asking in one step and executing later | rejected   |
| B. A single-use approval handle       | Covers both shapes; needs rules for reuse and changed arguments       | **chosen** |
| C. Match approvals to calls afterward | No API change; guesses                                                | rejected   |

B was chosen by the owner.

How the link travels:

| Carrier                                    | Trade-off                                                     | Verdict    |
| ------------------------------------------ | ------------------------------------------------------------- | ---------- |
| Namespaced keys in the existing `metadata` | No wire schema change; older peers accept the frames          | **chosen** |
| New payload fields and a new wire version  | Typed; older peers reject the frames and need a version dance | rejected   |

## Author API

```ts
const approval = await context.requestToolApproval("transferFunds", args);
if (approval.decision === "grant")
  await context.callTool("transferFunds", args, transfer, { approval });
```

```ts
expect.tool("transferFunds").toHaveBeenApprovedBeforeExecution();
```

A new method, not an overload of `requestApproval(input)`: any JSON is a valid
input there, so an object with `tool` and `input` could not be told apart.
`requestApproval` and the three existing approval matchers do not change.

The returned approval is returned for a rejection too. An agent that executes
with a rejected approval records exactly that, and the assertion fails. The SDK
does not block the call.

`callTool` refuses a value that this run's `requestToolApproval` did not return,
and ends the run as `ERROR` (`unobservable`), like a missing bridge option.

## Wire

| Frame                | Added                                                              |
| -------------------- | ------------------------------------------------------------------ |
| `approval.requested` | `metadata["causign.tool"]`: tool name. `input` holds the arguments |
| `tool.requested`     | `metadata["causign.approval"]`: the approval's `operationId`       |

An adapter that records both advertises `observe.approvalBinding`. The SDK
advertises it whenever it observes approvals.

## Verdict

An **execution** of the tool is an operation with `tool.started`, or one that a
mock completed or failed. Mocked calls count, because scenarios mock exactly the
tools that need approval. A rejected request is not an execution.

The assertion passes when there is at least one execution and every execution
satisfies all of these:

1. Its request names an approval operation of the same run.
2. That approval was requested for the same tool name.
3. Its recorded arguments are structurally equal to those of the request.
4. Its decision was `grant`, received before the tool request.
5. No earlier execution used it.

Otherwise it is `FAIL`, and the reason names the broken rule and cites both
operations. With no execution it is `FAIL`: use `not.toHaveBeenExecuted()` for
the rejection path. If either side's arguments were not recorded (too large, not
JSON), the result is `ERROR`, never `PASS`.

`.not` is not offered for this matcher: its negation has no clear meaning.

Required capabilities: `observe.approvals`, `observe.approvalBinding`,
`observe.toolRequests`, `observe.toolExecution`, `observe.toolResults`.

## Compatibility

| Runner | SDK or adapter | New assertion                                |
| ------ | -------------- | -------------------------------------------- |
| new    | new            | works                                        |
| new    | older          | `INCOMPATIBLE`                               |
| older  | new            | rejects the scenario as an unknown assertion |

Scenarios without the assertion behave as before in every combination.
`AgentContext` gains a method, which breaks code that implements that interface
itself, such as a hand-written test double.

## Version rule (V3-08)

- `schemaVersion` and `causign/1` stay while changes are additive: a new
  assertion type, capability, or `causign.*` metadata key.
- Removing a field, or changing what one means, needs a new version.
- A new payload field on the wire needs a capability, and is sent only to a peer
  that can read it. Otherwise use `metadata`.
- An artifact is readable by the version that produced it, or a newer one.
- Plans, traces and results record `metadata["causign.version"]`. The `causign.`
  prefix is reserved.

The rule goes into `docs/protocol-v1.md`.

## Limits that remain

- The adapter is trusted. It can record a link that its code did not enforce.
- Calls outside instrumentation are invisible.
- Equal arguments are compared as recorded; two values with the same JSON are the
  same to Causign.

## Tests

Failing tests first, end to end against a real child process: the three cases
above, reuse, changed arguments, two concurrent calls each with its own
approval, a mocked execution without approval, no execution, a foreign approval
object, unrecorded arguments, an adapter without the capability, a replayed plan,
and a hand-written JSONL adapter that links to a missing operation.

## Left to the builder

Type names, diagnostic and reason wording, how the report viewer words the new
assertion, and where the shared version string lives.
