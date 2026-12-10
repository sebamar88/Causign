# Findings

Baseline: `main` at `665ff19`, 2026-12-02, Windows 11, Node 26.13.1. The findings describe that commit; see [ROADMAP.md](ROADMAP.md#implementation-status) for what has been fixed since. Reproduce most behavior, at the baseline commit, with:

```sh
pnpm build
node docs/audit/v0.3.0/repro/run.mjs
```

**Evidence labels.** _Run_ means the coordinator executed it. _Reviewer_ means an independent reviewer executed it and the coordinator did not. _Code_ means read from source only.

This register describes `665ff19`. For what is fixed since, see the
[release report](RELEASE_REPORT.md#finding-status).

## Status of the external hypotheses

| ID     | Hypothesis                                   | Classification      | Assessed | Preliminary |
| ------ | -------------------------------------------- | ------------------- | -------- | ----------- |
| AUD-01 | Approvals are not causally bound to actions  | DESIGN LIMITATION   | P1       | P0          |
| AUD-02 | Work continues after the handler completes   | PARTIALLY CONFIRMED | P2       | P0          |
| AUD-03 | Skipped or incompatible suites exit 0        | PARTIALLY CONFIRMED | P2       | P1          |
| AUD-04 | Node 22 declared, not validated              | CONFIRMED           | P2       | P1          |
| AUD-05 | No hosted provider validation                | CONFIRMED           | P2       | P1          |
| AUD-06 | Redaction and inherited environment          | PARTIALLY CONFIRMED | P2       | P1          |
| AUD-07 | Vulnerable development dependencies          | PARTIALLY CONFIRMED | P2       | P2          |
| AUD-08 | Wrong classification of graceful degradation | DESIGN LIMITATION   | P2       | P2          |
| AUD-09 | Publishing despite incomplete acceptance     | CONFIRMED           | P1       | P1          |
| AUD-10 | Broken architecture documentation reference  | CONFIRMED           | P2       | P2          |

No P0 was established.

---

## P1

### V3-01: Replaying a plan can pass where running the scenario cannot

- **Confidence:** high (run; reviewers: architect, adversary, Codex).
- **Packages:** `@causign/core`. **Where:** `core/src/execute.ts:340-378`; the missing rules are `core/src/compile.ts:84` and `:152`; `plan.schema.json` has no minimum number of assertions.
- **Reproduce:** record a plan for `not.toHaveBeenRequested("delete_file")`; run it with `executePlan` against an agent that declares `remove_file` and calls it. Or replay it with `assertions: []`.
- **Expected:** `ERROR`, as `runScenario` reports. **Actual:** `PASS` in both cases.
- **Root cause:** validation that gives a `PASS` its meaning lives in scenario preparation. `negotiate` drops the `tool:` capability strings, so the capability comparison in replay cannot notice a rename.
- **Fix:** in `executePlanWith`, reject an empty assertion list and apply the shared undeclared-tool check to the raw `adapter.ready`, keeping the `undeclared` opt-out.
- **Regression test:** both cases above in `core/test/execution.test.ts`.
- **Compatibility:** some replays become `ERROR`. No wire change. **Effort:** 0.5 d.
- **Limits:** the CLI does not use `executePlan`. Adapters that declare no tools stay unchecked.

### V3-02: Frames sent after the grace period are dropped and the run passes

- **Confidence:** high (run; reviewer: adversary, Codex).
- **Packages:** `@causign/core`. **Where:** `core/src/execute.ts:508` (grace timer), `:569` (timeout after a terminal is ignored), `core/src/transport/process.ts:115-122` (output destroyed before the process ends).
- **Reproduce:** a raw adapter sends `run.completed`, waits 1.4 s, reports `tool.requested` and `tool.started delete_db`, and writes a marker.
- **Expected:** `ERROR`; the same frames sent inside the grace period give `protocol-violation`. **Actual:** `PASS` for `not.toHaveBeenExecuted("delete_db")`, and the effect happened.
- **Root cause:** the evidence stream is closed while the agent is still alive.
- **Fix:** after the terminal, close the agent's input but keep reading and validating its output until the process has ended, including through termination. Any further frame is a violation. A process that lingers silently gets a diagnostic. Do **not** simply turn the grace timeout into `ERROR`: the runner never closes input before that timer, so every SDK agent reaches it on a normal run (found by Codex, checked in code).
- **Regression test:** late frames before and during termination; a normal SDK run still passes; a recorded violation stays `FAIL`.
- **Compatibility:** `ProcessConnection` is public and needs a way to close input only; custom connections must be considered. Likely shortens normal runs by the grace period. **Effort:** 1-2 d.
- **Limits:** applies to raw or translating adapters; the SDK refuses to send after its terminal. Silent effects stay unobservable.

### AUD-01: An approval matcher does not say what was approved

- **Confidence:** high (run; reviewers: adversary, Codex; earlier audit EC-05).
- **Packages:** `protocol`, `core`, `sdk`. **Where:** `core/src/assertions/approvals.ts`, `sdk/src/dsl.ts:138`, `approval.requested` in `protocol.schema.json`.
- **Reproduce:** approve `read_report`, then execute `transferFunds`; or execute first and ask afterwards. A third case (reviewer): the approval is rejected and the agent acts anyway.
- **Expected by a reader of "what needed approval":** the matcher concerns the action. **Actual:** `approval.toHaveBeenGranted()` passes in all of these.
- **Documented:** yes, `docs/scenarios.md` "Not in this version". The matcher keeps its documented promise, which is why this is not P0. `packages/cli/README.md` and the README example invite a stronger reading.
- **Root cause:** no recorded relation between an approval and an operation.
- **Fix:** a single-use grant issued for a reserved call: call id, tool name and an argument snapshot, consumed when execution starts; mismatch or reuse is a violation; a capability negotiated on both sides; a matcher such as `expect.tool(x).toHaveBeenApprovedBeforeExecution()` that does not pass vacuously when nothing executed. Never infer the link from timing. The closed `approval.requested` payload already has a `metadata` object that could carry a first version; a new field needs a protocol version rule.
- **Meanwhile:** assert `not.toHaveBeenExecuted` on the reject path, and reword the public claims.
- **Regression test:** the three cases, plus reuse, changed arguments, two concurrent calls, rejection, and an adapter without the capability (`INCOMPATIBLE`).
- **Compatibility:** additive if gated. **Effort:** design 2 d, implementation 4-6 d.
- **Limits:** even then the guarantee covers calls made through instrumented code. Expiry and revocation have no model today.

### AUD-09: A release can be published without green acceptance of its commit

- **Confidence:** high (run: GitHub run history; reviewers: release, security, Codex).
- **Where:** `.github/workflows/publish.yml` (one Linux job, no dependency on `ci.yml`); no branch protection.
- **Evidence:** push run 46973043271 for `665ff19` started 21:19:13, ended **failure** at 21:34:15 with macOS cancelled. Publish run 46973893168 was dispatched at 21:23:57 and published at 21:26:40-21:27:18.
- **Mitigation that happened by chance:** the pull-request run on an identical tree passed all six jobs; its macOS job finished at 21:26:26.
- **Expected:** publication refuses. **Actual:** published, immutably.
- **Fix:** require a successful run of the acceptance workflow for the exact `main` commit, or call it as a reusable workflow that publication `needs`. Matching six check names alone can mix attempts or workflows (Codex).
- **Regression test:** a unit test of the gate script for success, failure, cancelled, skipped, pending and missing.
- **Compatibility:** releases wait for macOS capacity. **Effort:** 0.5-1 d.
- **Disagreement:** Codex rates P2 because publication is manual, `main`-only, approved and runs local checks. Kept at P1: it already happened, and those checks cover one of the four supported platforms.

---

## P2

### AUD-02: A call made after the handler returns leaves no evidence

- **Confidence:** high (run). **Packages:** `sdk`. **Where:** `sdk/src/bridge.ts:302` (`active()` throws before `tool.requested`).
- **Reproduce:** the handler schedules `callTool("delete_account")` and returns. **Actual:** the tool does not run, and `not.toHaveBeenRequested` is `PASS`. A direct side effect scheduled the same way does happen and also passes.
- **Held:** a tool already started but not awaited gives `ERROR`; microtask and detached Vercel generation cases gave `FAIL` or `ERROR` (reviewer). Late calls do **not** bypass interception.
- **Root cause:** the bridge discards what it cannot add to a finished run.
- **Documented:** yes, as EC-18 in `docs/results-and-security.md`.
- **Fix:** define the work a handler owns, and offer a tracked scope that must settle before the terminal, ending in `run.errored` while the run is still open if it cannot. Revisit after V3-02, which may allow late attempts to be reported. Arbitrary detached callbacks remain outside any guarantee.
- **Disagreement:** earlier audit rated P1; the adversary called the `PASS` correct for execution; Codex rated P2. P2 adopted: the effect is blocked, the intent is lost.
- **Compatibility:** opt-in. **Effort:** 2 d.

### AUD-03: A suite where everything is skipped exits 0

- **Confidence:** high (run). **Where:** `core/src/results.ts` (`suiteExitCode`).
- **Actual:** all skipped exits **0**. All incompatible exits **3**: that half of the hypothesis is false. An empty suite is `ERROR`.
- **Documented:** `PASS/SKIP` exiting 0 is documented; a run that judged nothing is the problem.
- **Fix:** non-zero when no scenario was judged, with an explicit opt-out. **Test:** all skip, skip plus pass. **Compatibility:** changes an exit code; do it in 0.3.0. **Effort:** 0.5 d.

### AUD-04: Node 22 is declared and never tested

- **Confidence:** high (workflows). `engines: >=22` in every package; CI and publish pin 24.21.0.
- **Evidence:** reviewer smoke test of published `0.2.1` on Node 22.0.0 (`causign --help`, imports) worked. No suite run. No defect shown.
- **Fix:** a Node 22 job on Linux and Windows, or narrow `engines`. Also check TypeScript config loading on early 22. **Effort:** 0.5 d plus whatever it finds.

### AUD-05: No validation against hosted model providers

- **Confidence:** high. CI uses the AI SDK's mock models; earlier live evidence is a local Ollama experiment.
- **Impact:** provider-specific behavior (tool-call ids, invalid arguments, finish reasons, error shapes) is untested against reality. No defect shown.
- **Fix:** record real responses once and replay them; then an opt-in smoke job with a spending limit. Needs owner authorization for paid calls. **Effort:** 3 d.

### AUD-06: Secrets and the inherited environment

- **Confidence:** high (run). **Where:** `core/src/transport/process.ts:71` (full parent environment), `core/src/redact.ts`.
- **Actual:** an inherited variable with a credential-like name is removed; one with a neutral name and a secret passed as a tool argument are written to the trace.
- **Documented:** yes, best effort. The undocumented defect in this area is V3-03.
- **Fix:** an option to inherit only listed variables, and user-declared redaction patterns or fields. Keep the ability to pass required variables without persisting them.
- **Compatibility:** opt-in. **Effort:** 2 d.

### AUD-07: Development dependency advisories

- **Confidence:** high (run). `pnpm audit`: 17 (4 critical, 3 high, 9 moderate, 1 low), development tooling. `--prod`: `zod` 4.6.5 through the peer `ai`, a lockfile matter that does not ship.
- **Fix:** upgrade `vitest` and its coverage package, refresh the lockfile. **Effort:** 0.5-1 d.

### AUD-08: An application that recovers from an outage cannot be tested

- **Confidence:** high (run: `dx03-own-agent` "swallowed"; code: `adapter-vercel/src/handler.ts:78`).
- **Actual:** if the last model call failed and the application returned a fallback, the result is `ERROR`. A retried call that then succeeds can pass.
- **Intentional and documented.** It prevents judging an outage as behavior, at the price of making graceful degradation untestable.
- **Fix, if wanted:** a per-scenario declaration that provider failure is the condition under test. Never the default. **Effort:** 1-2 d.

### AUD-10: The protocol document cites a design that was never committed

- **Confidence:** high (run: link check of 62 files, 1 broken). `docs/protocol-v1.md:3` points to `superpowers/specs/...`; `.gitignore:7` excludes it.
- **Fix:** commit the lifecycle rules it defines, or remove the claim; add a link check to CI. **Effort:** 0.5 d.

### V3-03: An environment secret in another JSON spelling is saved

- **Confidence:** high (run). **Where:** `core/src/redact.ts:19-31`, `core/src/trace.ts:60`.
- **Reproduce:** an invalid frame contains the secret with `/` written as `\/`. **Expected:** removed. **Actual:** in `rawFrame` of the trace.
- **Root cause:** literal replacement over raw text; only `JSON.stringify` spellings are known.
- **Fix:** when the line parses, redact the decoded keys and values and store that, marked as normalized. When it does not parse and secrets are configured, keep only safe metadata, since literal fallback has the same hole (Codex).
- **Test:** `\/`, `\uXXXX`, truncated frame. **Compatibility:** raw text of broken frames changes. **Effort:** 0.5-1 d.

### V3-04: `times: { min: 0 }` cannot fail

- **Confidence:** high (run). **Where:** `core/src/compile.ts:69` (`checkBounds`).
- **Actual:** `PASS` for any behavior; the negated form always fails.
- **Fix:** reject `(min ?? 0) === 0 && max === undefined`; keep `max: 0`. **Test:** both forms, plus `executePlan`. **Effort:** 0.5 d.

### V3-05: The reason a handler failed is missing from the result

- **Confidence:** high (run on published `0.2.1`). **Where:** `core/src/execute.ts` records a diagnostic for `run.errored`, not for `run.failed`.
- **Actual:** `FAIL` with only "no output observed"; the message is only in the trace file. A thrown tool error can leave `FAIL` with every assertion passing.
- **Fix:** add the redacted `run.failed` message as a diagnostic and print it. **Test:** secret in the message stays redacted. **Effort:** 0.5 d.

### V3-06: `.not` is typed `any`

- **Confidence:** high (`sdk/dist/dsl.d.ts`; reviewer ran `tsc`). A misspelled matcher after `.not` compiles and fails only at runtime (`ERROR`, not a false pass).
- **Fix:** name the matcher types. **Test:** a `@ts-expect-error` case. **Effort:** 0.5 d.

### V3-07: Documented bridge examples disable the typo guard

- **Confidence:** high (reviewer; code). Without `{ tools }`, `not.toHaveBeenExecuted("refnud")` passes. `docs/scenarios.md` states the limit; the examples do not use the guard.
- **Fix:** pass `tools` in every example; consider a warning diagnostic when a negative assertion cannot be checked. **Effort:** 0.5 d.

### V3-08: Stored artifacts changed without a version change

- **Confidence:** high (reviewer: git history). `0.2.0` added fields to plans and assertions with `schemaVersion: "1"` and closed schemas; results do not record the runner version.
- **Fix:** record the producing version; state a rule for new fields. **Compatibility:** itself needs that rule. **Effort:** 1 d.

### V3-09: The whole publish job holds publishing rights

- **Confidence:** high (workflow). `id-token: write` covers install, build and tests; actions are pinned by tag.
- **Fix:** test and pack without the permission, publish the same archives from a second job, pin actions by commit. **Effort:** 1 d.

### V3-10: Release traceability

- **Confidence:** high (run: no protection, rulesets, tags or releases; no attestations for `0.1.1` and `0.2.0`; reviewer for the rest).
- **Fix:** ruleset on `main`, tags and releases from the workflow, advisory and deprecation for `0.1.x`. **Effort:** 0.5 d plus owner decisions.

---

## P3

| ID    | Finding                                                                                                                                                      | Evidence                                   | Fix                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------ |
| V3-11 | A non-zero exit or signal after the terminal is ignored; the run passes                                                                                      | reviewer, run (`evil-exit-nonzero`); Codex | decide the contract; at least a diagnostic |
| V3-12 | A child of an agent that exits by itself can survive. On POSIX only the direct child is signalled                                                            | reviewer (Windows); POSIX from code only   | one shared tree cleanup; document          |
| V3-13 | Missing-config message; stale `agent-discovery.md` with a local user name; non-compiling adapter example; handshake messages; no `--version`; maturity table | see DEVELOPER_EXPERIENCE.md                | text and small CLI changes                 |
| V3-14 | Replay sends the plan's limits instead of the merged ones; `run.cancel` never sent; adapter-name special case in protocol; duplicated tables                 | see ARCHITECTURE_REVIEW.md                 | with nearby work                           |
