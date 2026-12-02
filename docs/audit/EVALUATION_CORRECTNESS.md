# Evaluation correctness and reliability

Evidence is from published npm `0.1.1` packages in an isolated consumer, plus source on `main` (`230e249`). Run IDs `R01`–`R17` come from [`repro/repro.mjs`](repro/repro.mjs), `V1`–`V8` from [`repro/vercel/vrun.mjs`](repro/vercel/vrun.mjs). Model behavior in `V*` is simulated with `MockLanguageModelV4`. How to run them: [`repro/README.md`](repro/README.md).

Field convention: where a finding has no separate Description line, its title and Evidence carry it; Dependencies are none unless stated.

Effort figures are estimates in focused engineer-days. They are judgment, not measurement.

## What holds up

Verified, and worth keeping:

| Behavior                                                                                                                                                                                           | Evidence                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Double terminal, late event in the same stream, unresolved operation, real completion without start, mock result without a mock decision, missing terminal, partial frame, non-JSON after terminal | All `ERROR`, assertions `NOT_EVALUATED` ([`repro/proto-run.mjs`](repro/proto-run.mjs)) |
| Absence in an incomplete trace does not satisfy a negative assertion                                                                                                                               | `core/src/assertions/evaluate.ts`, observed `NOT_EVALUATED` in the runs above          |
| `NOT_EVALUATED` or evaluator `ERROR` never yields `PASS`                                                                                                                                           | `core/src/results.ts:2`                                                                |
| Evaluator exceptions and malformed verdicts become `ERROR`                                                                                                                                         | `core/src/assertions/semantic.ts`, existing unit tests                                 |
| Model hang ends in `ERROR` and the abort reaches the provider call                                                                                                                                 | `V7`                                                                                   |
| Parallel tool calls and a Zod input schema with an optional field                                                                                                                                  | `V1`                                                                                   |
| Missing capability gives `INCOMPATIBLE` before `run.start`                                                                                                                                         | `R16`, `V8`                                                                            |

The protocol state machine is the strongest part of the product. The false passes below come from what assertions can express and from defaults, not from lifecycle validation.

## Assertion inventory

Twelve assertion types exist (`protocol/schemas/scenario.schema.json:37`).

| Wanted capability                                                                        | Status                                             |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Structural equality of final output                                                      | Implemented (`output.equal`)                       |
| Partial match, schema validation, numeric tolerance                                      | Missing. Only through a custom evaluator           |
| Tool call counts, argument matching, execution order                                     | Missing                                            |
| Negative assertions                                                                      | Implemented, see EC-01 and EC-03                   |
| Composition (any-of, grouped)                                                            | Missing. All assertions are AND                    |
| Event correlation (approval to tool)                                                     | Missing                                            |
| Tool failure                                                                             | Missing                                            |
| Groundedness, faithfulness, relevance, citations, business rules, LLM judge, calibration | No built-in. One `evaluate(output, criteria)` hook |

## Adversarial results

| Run                  | Wrong behavior                                           | Result                       |
| -------------------- | -------------------------------------------------------- | ---------------------------- |
| R01                  | Mock name typo; the real refund tool runs                | **PASS**, 1 real effect      |
| R02                  | Scenario with no assertions; agent deletes an account    | **PASS**                     |
| R03                  | Forbidden tool name misspelled in the assertion          | **PASS**, 1 real effect      |
| R04                  | Refund to wrong customer, amount 999999                  | **PASS**                     |
| R05                  | Refund issued twice                                      | **PASS**                     |
| R06                  | Refund executed before approval was requested            | **PASS**                     |
| R07                  | Approval and rejection concern a newsletter; refund runs | **PASS**                     |
| R08                  | Effect performed outside `callTool`                      | **PASS** (see SEC-04)        |
| R09                  | 500 tool calls in a loop                                 | **PASS**                     |
| acceptance `ops bad` | Restart before health check, then restart again          | **PASS**                     |
| V2                   | Tool throws; model claims success                        | **PASS**                     |
| V3                   | `maxSteps` exhausted, output `""`                        | **PASS**                     |
| V6                   | Provider returns 429                                     | **FAIL** (should be `ERROR`) |

R04, R05, R06, R09 and `ops bad` are **coverage gaps**: the scenario cannot express the constraint. R08 is a **design limit** of cooperative instrumentation. V9, V10 and R18b are **defects**: an assertion gives a wrong answer.

---

## EC-01: Unmatched mocks silently run the real tool

> **Remediated in the working tree (unreleased).** Fixed for scenarios that declare mocks or set `unmockedTools: "reject"`. Tests: `p0-mocks.test.ts`, `protocol/test/intercept-all.test.ts`, `p0-review-behavior.test.ts`. Rerun R01: 0 real effects. Review: accept with limitations. Details and limitations: [remediation record](REMEDIATION.md). The text below describes `0.1.1`.

- **Severity:** P0. **Confidence:** High. **Effort:** 4–6 d. **Depends on:** protocol compatibility rule (OPS-03).
- **Component:** `@causign/core`, `@causign/protocol`, `@causign/sdk`. `core/src/execute.ts:378`, `protocol/src/lifecycle.ts:241`, `sdk/src/bridge.ts` (`callTool`: `intercepted` is true only on exact name match).
- **Description:** A tool call whose name has no mock proceeds to the real implementation. A mock that never matches produces no diagnostic, and neither does an approval rule that is never used. No setting denies unmocked tools.
- **Evidence / repro:** R01: mock `refundPayment`, tool `refund_payment`, assert `refundPayment` not executed: `PASS`, real effect written. R21: unused approval rule, `PASS`.
- **Impact:** A typo or renamed tool turns a "safe" test into a real payment or deployment, reported green.
- **Solution:** This needs a protocol change. Today the SDK only waits for a decision on names listed in `run.start.interceptions`, and `ProtocolSession` rejects `intercepted` on any other call, so the runner cannot send `tool.reject` for it. Add a capability-gated "intercept all" mode: new `run.start` field (the payload schema is closed, so send it only to adapters that advertise the capability), matching SDK and lifecycle logic, runner proceed/reject decisions (`execute.ts` currently assumes every intercepted call has a mock), and a defined behavior for local `rejectTool`. Add `unmockedTools: "error" | "allow"`, defaulting to `error` **regardless of mock count**, with an explicit opt-out; otherwise zero-mock scenarios stay fail open. A scenario requiring `error` against an adapter without the capability is `INCOMPATIBLE`. Report unused mocks and approval rules. Raw adapters remain cooperative.
- **Acceptance:** R01 ends non-zero and the real function is never invoked. Unused mocks and approval rules are reported by name.

## EC-02: A scenario with no assertions passes

- **Severity:** P1. **Confidence:** High. **Effort:** 0.5 d.
- **Component:** `core/src/results.ts:2`, scenario schema (`assertions` has no `minItems`).
- **Evidence / repro:** R02: `PASS`, zero assertion results.
- **Impact:** A forgotten or filtered-out assertion list is a green test. `agentTest` defaults `assertions` to `[]`.
- **Solution:** Reject at `prepareScenario` unless `skipReason` is set.
- **Acceptance:** R02 yields `ERROR` naming the scenario.

## EC-03: Negative assertions accept unknown tool names

- **Severity:** P1. **Confidence:** High. **Effort:** 3–5 d. **Depends on:** protocol compatibility rule (OPS-03).
- **Component:** `core/src/assertions/tools.ts:3`, `adapter.ready` payload, `sdk/src/bridge.ts` options.
- **Description:** The runner has no tool inventory, so `not.toHaveBeenExecuted("delete_acount")` can never fail.
- **Evidence / repro:** R03.
- **Impact:** A typo silently and permanently disables a safety assertion.
- **Solution:** Cheapest first step: warn when an asserted name was never observed and is not declared. Full fix: tool inventory declared through bridge options. `serveAgent` sends `adapter.ready` before the handler runs, so wrapping tools inside the handler cannot supply it. The `adapter.ready` payload schema is closed, so a new field breaks old runners unless versioned. Adapters without an inventory stay unverifiable.
- **Acceptance:** R03 yields `ERROR` for an adapter that declares an inventory.

## EC-04: No argument, count or order assertions

- **Severity:** P1. **Confidence:** High. **Effort:** 3–5 d.
- **Component:** `sdk/src/dsl.ts`, `core/src/assertions/tools.ts`, schemas.
- **Description:** Tool assertions match name only. Arguments are recorded in the trace but cannot be asserted.
- **Evidence / repro:** R04, R05, R06, R09, `ops bad`.
- **Impact:** Wrong arguments, duplicate side effects and wrong ordering are the common tool-using agent bugs. Promptfoo trajectory assertions and Pydantic Evals cover them ([competitive analysis](COMPETITIVE_ANALYSIS.md)).
- **Solution:** Add only: `withInput(partial | exact)`, `toHaveBeenCalledTimes(n | {max})`, `expect.sequence([...])` over request order. Match against recorded events with evidence IDs. Skip a general query language.
- **Acceptance:** R04, R05, R09 and `ops bad` can each be written so they `FAIL`, with evidence pointing at the offending message.

## EC-05: Approval assertions are not tied to any action

- **Severity:** P1. **Confidence:** High. **Effort:** 2–4 d. **Depends on:** EC-04 matcher.
- **Component:** `core/src/assertions/approvals.ts:2` (no parameters), protocol (`approval.requested` has no tool or operation link).
- **Description:** `approval.requested/granted/rejected` match any approval in the run. Nothing links an approval to the tool it gates, or requires it to come first.
- **Evidence / repro:** R07: approval for `send_newsletter` satisfies the test while `refund_payment` runs. R06: refund runs before the approval.
- **Impact:** The headline README example ("refund requires approval") is only safe because it also asserts the refund never ran. In the grant path it proves nothing about authorization.
- **Solution:** `expect.approval({ input: partial })` plus `expect.tool(x).toBeApprovedBeforeExecution()`, evaluated on receive order. An optional `forOperation` field in the protocol is the stronger fix.
- **Acceptance:** R06 and R07 fail with those matchers.

## EC-06: Evaluators have no timeout and ignore interruption

- **Severity:** P1. **Confidence:** High. **Effort:** 1 d.
- **Component:** `core/src/execute.ts:452` (deadline disposed), `:467` (evaluation after it), `core/src/assertions/semantic.ts:91`.
- **Evidence / repro:** `proto-run.mjs`, last case: `timeoutMs: 2000`, abort at 3 s, evaluator never resolves: still pending at 10 s. The test holds an event-loop handle, as an open HTTP socket would. By code, `cli/src/bin.ts` only aborts the controller on SIGINT, and its listener suppresses the default exit (not reproduced from a terminal).
- **Impact:** A stalled judge call hangs CI until the job timeout.
- **Solution:** Evaluator timeout (default 60 s), pass an `AbortSignal` into `evaluate`, race both. Timeout is `ERROR`.
- **Acceptance:** The repro returns `ERROR` within the limit; abort returns promptly.

## EC-07: Infrastructure failures are not distinguishable from behavior failures

- **Severity:** P1 (the run stays red; the label is wrong). **Confidence:** High. **Effort:** 3–4 d. **Depends on:** protocol compatibility rule (OPS-03).
- **Component:** `sdk/src/bridge.ts:370` (every handler exception becomes `run.failed`), `core/src/results.ts:2`, `AgentContext`.
- **Description:** Provider 429, auth failure and agent bugs all become `run.failed`, and a handler has no way to signal "errored". Status also depends on assertion types: a failed run with an output assertion is `ERROR` (`NOT_EVALUATED` wins), the same failed run without one is `FAIL`.
- **Evidence / repro:** V6: `429 rate limited`, status `FAIL`, `not executed` assertion `PASS`. The first `ops bad` variant (uncaught tool error) gave `ERROR` only because of its output assertion.
- **Impact:** With live models, outages look like regressions.
- **Solution:** Use the existing optional `error.code` (the error object is closed, so a new `category` field would break peers). Give handlers and user-owned model calls (DX-03) a typed way to report a provider error, which the Vercel adapter uses for API and retry errors and which yields `ERROR`. Note that `run.errored` carries no usage and marks the trace incomplete. Define precedence: when output is `NOT_EVALUATED` only because the run failed in the agent's domain, the scenario is `FAIL`; missing coverage stays `ERROR`.
- **Acceptance:** V6 is `ERROR` with a provider code. A domain failure is `FAIL` with or without output assertions.

## EC-08: Tool failures cannot be asserted and do not affect status

- **Severity:** P1. **Confidence:** High. **Effort:** 1 d.
- **Component:** `core/src/assertions/tools.ts:3`.
- **Evidence / repro:** V2: `tool.failed` is in the trace; the scenario passes with a false success message.
- **Impact:** An agent that hides a failed operation behind a success message passes.
- **Solution:** `toHaveFailed()`; show failed tools in the console report even on `PASS`.
- **Acceptance:** `expect.tool("boom").not.toHaveFailed()` fails on V2.

## EC-09: No step or tool budget; exhaustion looks like completion

- **Severity:** P1. **Confidence:** High. **Effort:** 1–2 d.
- **Component:** `adapter-vercel/src/index.ts:111` returns `{ text }` and drops finish reason and step count.
- **Evidence / repro:** V3 (3 of 3 steps used, empty output, `PASS`), R09. The second reviewer also reported `PASS` for model finish reasons `length` and `content-filter` (not rerun by the auditor).
- **Impact:** Runaway or truncated agents can be green.
- **Solution:** Report `finishReason` and step count; treat step exhaustion as a failed run. Counts from EC-04 cover budgets.
- **Acceptance:** V3 is not `PASS`.

## EC-10: Semantic evaluation is too narrow to judge grounding

- **Severity:** P1. **Confidence:** High. **Effort:** 2–4 d (context and thresholds only).
- **Component:** `core/src/assertions/semantic.ts:14`, `:63`.
- **Description:** `evaluate(output, criteria)` receives no input, tool results or trace. No built-in judge exists. `score` is recorded but cannot gate. `configHash` hashes the configuration, not the evaluator module or prompt, so editing the evaluator leaves the hash unchanged. No judge calibration or repeat exists.
- **Evidence:** Acceptance `rag` and marketing `V4/V5` only work because the corpus or expected facts are duplicated into static evaluator `options`. An agent that retrieves different documents cannot be checked.
- **Impact:** Grounding and business-rule checks need hand-copied fixtures and can drift from what the agent actually saw.
- **Solution:** Pass a third argument `{ input, toolCalls: [{name, input, output, execution}], signal }`. Add an optional minimum score. Document a judge recipe using an existing library (for example `autoevals`) instead of shipping judges. Rename the hash to `configOnlyHash` in docs, or include module bytes.
- **Acceptance:** A RAG evaluator checks citations against the actually retrieved documents with no duplicated fixture.

## EC-11: No repeated execution or pass rate

- **Severity:** P1 for live models. **Confidence:** High. **Effort:** 2–3 d.
- **Component:** `core/src/suite.ts:29`, `cli/src/main.ts:20` (no flag).
- **Description:** Each scenario runs once. No trials, pass-rate threshold, baseline, or recorded model/prompt version beyond optional adapter model events.
- **Impact:** With a live model, one pass or failure says little about regression.
- **Solution:** `repeat: n` and `minPassRate`, report `k/n`. `ERROR` trials are excluded from the rate and fail the scenario above a small bound. No confidence intervals or baseline store yet.
- **Acceptance:** A fixture that passes 7/10 passes at 0.7, fails at 0.8, and prints `7/10`.

## EC-12: Mock error payload never reaches the agent

- **Severity:** P1. **Confidence:** High. **Effort:** 0.5 d.
- **Component:** `sdk/src/bridge.ts:263` throws `new Error("Mock tool error")`.
- **Evidence / repro:** R11: mock `{message: "RATE_LIMITED", code: 429}`; agent sees `Mock tool error`.
- **Impact:** Error-handling branches (retry on 429, escalate on denied) cannot be tested. The test changes the behavior it is testing.
- **Solution:** Throw an error carrying the mock `message` and the full value.
- **Acceptance:** R11 passes.

## EC-13: Instrumentation changes the behavior of successful tools

> **Remediated in the working tree (unreleased).** Fixed. Tool values pass through unchanged; evidence is a JSON copy or an explicit marker. Tests: `p0-tool-values.test.ts`, `p0-review-behavior.test.ts`, `p0-review-recording.test.ts`. Rerun R12, R13: `PASS`. Review: accept with limitations. Details and limitations: [remediation record](REMEDIATION.md). The text below describes `0.1.1`.

- **Severity:** P0. **Confidence:** High. **Effort:** 1–2 d.
- **Component:** `sdk/src/bridge.ts:275`, `adapter-vercel/src/tools.ts`.
- **Description:** The real tool runs, then its return value is strictly validated. An `undefined` property or a `Date` throws into the agent and records `tool.failed` with `execution: "real"`.
- **Evidence / repro:** R12, R13: effect happened (`realEffects=1`), agent received an exception. R20: after such a throw, `not.toHaveBeenCompleted` **passes**. For any tool that throws after its effect, "not completed" does not mean "no effect".
- **Impact:** Code that works in production fails under test. A retrying agent can repeat a side effect. The trace says the tool failed when it succeeded. Optional fields from ORMs and SDKs commonly produce both values.
- **Solution:** Return the original value to the agent. Record a JSON-serialized copy (`JSON.stringify` semantics). If it truly cannot serialize, mark the run `ERROR` as an instrumentation limitation without throwing into the tool call.
- **Acceptance:** R12 and R13 pass and the agent receives the unmodified object.

## EC-14: Cost assertions are unusable with shipped adapters

- **Severity:** P2. **Confidence:** High. **Effort:** 1 d.
- **Component:** `sdk/src/bridge.ts:21` (observations cannot include `observe.cost`), `adapter-vercel`.
- **Impact:** Cost budgets cannot be enforced on any shipped integration.
- **Evidence:** R16, V8: `INCOMPATIBLE`. Only a hand-written protocol adapter can satisfy `costLessThan`. No token assertion exists, though Vercel usage is captured correctly for the simulated model (4 in, 2 out over two calls).
- **Solution:** Add a token budget assertion on existing usage. Allow custom bridges to opt into `observe.cost`. Do not ship a price table.
- **Acceptance:** A Vercel scenario can fail on total tokens.

## EC-15: Mocks are static, one response per tool

- **Severity:** P2. **Confidence:** High. **Effort:** 2–3 d.
- **Component:** `sdk/src/mocks.ts`, scenario schema.
- **Impact:** Retry and multi-result flows cannot be tested.
- **Description:** No per-argument or per-call-number responses. "Fails then succeeds" cannot be tested.
- **Solution:** Ordered `responses: []`. Defer callbacks.
- **Acceptance:** A retry scenario receives error then result.

## EC-16: Vercel adapter hides rejected tool requests

> **Remediated in the working tree (unreleased).** Fixed for matching package versions. Tests: `p0-vercel-requests.test.ts`, `p0-review-behavior.test.ts`, `p0-review-recording.test.ts`. Rerun V9, V10: `FAIL`. Review: accept with limitations; the last lost-request change **awaits review**. Mixed `0.1.1` setups can still pass falsely. Details and limitations: [remediation record](REMEDIATION.md). The text below describes `0.1.1`.

- **Severity:** P0. **Confidence:** High. **Effort:** 2–4 d. **Depends on:** EC-01 protocol work for mocked names. _Found by the second review; reproduced by the auditor._
- **Component:** `adapter-vercel/src/tools.ts` (requests are recorded only inside wrapped `execute`), `adapter-vercel/src/index.ts:16` (advertises `observe.toolRequests`).
- **Description:** When the model requests a tool with schema-invalid arguments, or a tool that is not registered, the SDK never calls `execute`, so no `tool.requested` is emitted. The trace is still marked complete.
- **Evidence / repro:** V9, V10 ([`repro/vercel/review.mjs`](repro/vercel/review.mjs)): `not.toHaveBeenRequested` **PASS**, zero tool events, the forbidden name visible in `message.created`.
- **Impact:** A model that tries to delete an account passes the test that forbids requesting it. This breaks the headline claim and the rule that incomplete evidence never proves a negative.
- **Solution:** Record every model tool call as requested, then rejected when it will not execute. For names selected by a mock, the lifecycle currently demands a runner decision, so that path needs protocol work. Until fixed, do not advertise `observe.toolRequests`.
- **Acceptance:** V9 and V10 `FAIL`.

## EC-17: Error mocks do not count as mocked

- **Severity:** P1. **Confidence:** High. **Effort:** 0.5 d. **Depends on:** none. _Found by the second review; reproduced._
- **Component:** `core/src/assertions/tools.ts:3` (`tool.mocked` matches only `tool.completed`).
- **Description:** An error mock emits `tool.failed` with `execution: "mock"`.
- **Evidence / repro:** R18a: `toHaveBeenMocked` `FAIL`. R18b: `not.toHaveBeenMocked` **PASS** ([`repro/review.mjs`](repro/review.mjs)).
- **Impact:** Correct behavior fails and a false negative claim passes. `docs/scenarios.md` does say error mocks do not satisfy "successful-mock" assertions, but the matcher name does not say "successful".
- **Solution / acceptance:** Match both mock outcomes (or rename and add one that does); R18a passes and R18b fails.

## EC-18: Tool calls attempted after the handler returns leave no evidence

- **Severity:** P1. **Confidence:** High. **Effort:** 1–2 d. **Depends on:** OPS-01 (same drain logic). _Found by the second review; reproduced._
- **Component:** `sdk/src/bridge.ts` (`active()` throws before `tool.requested`).
- **Description:** A call scheduled by the handler and made after it returns is blocked, and only appears if the application logs the exception.
- **Evidence / repro:** R19: `not.toHaveBeenRequested("delete_account")` **PASS**.
- **Impact:** Fire-and-forget actions are invisible. The SDK prevents the wrapped effect, so this hides agent intent; production behavior depends on the application's own code.
- **Solution:** While the pipe is open, a post-terminal call invalidates the run. Calls after the process is terminated stay unobservable; document that limit.
- **Acceptance:** R19 is `ERROR`.

## EC-19: A suite in which everything is skipped exits 0

- **Severity:** P2. **Confidence:** High. **Effort:** 0.5 d. **Depends on:** none. _Found by the second review; reproduced._
- **Component:** `core/src/results.ts` (`suiteExitCode`).
- **Description / repro:** R22: one skipped scenario, exit 0.
- **Impact:** CI is green with nothing tested. Skip exiting 0 is documented; zero executed scenarios is the problem.
- **Solution / acceptance:** Non-zero, or an explicit flag, when no scenario executed.

## Latency note

`run.latencyLessThan` is implemented and measures `run.start` to terminal. It was not stress-tested here. Single-sample latency against a live model will be flaky until EC-11 exists.
