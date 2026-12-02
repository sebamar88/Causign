# Production readiness

> **Update:** the five P0 findings are fixed in the working tree (not committed or released). The assessment below describes `0.1.1`. See the [remediation record](REMEDIATION.md) and the reassessed [roadmap](IMPLEMENTATION_ROADMAP.md#reassessment-after-the-p0-sprint).

## Rating scale

- **Not ready:** a verified defect or gap can give a wrong verdict, leak data, or block normal use.
- **Preview:** works on supported paths; known gaps need user workarounds.
- **Usable:** works for external users with documented limits.
- **Ready:** Usable plus demonstrated on real workloads and maintained compatibility.

No dimension is rated Ready.

| Dimension                   | Rating               | Criterion and evidence                                                                         |
| --------------------------- | -------------------- | ---------------------------------------------------------------------------------------------- |
| Packaging and starter       | Preview              | npm path works; pnpm first command fails; no license                                           |
| Protocol and trace validity | Usable               | Eight malformed or contradictory streams all `ERROR`; no compatibility policy                  |
| Assertion correctness       | Not ready            | EC-01, 13, 16 (P0); EC-17, 18 and other P1                                                     |
| Assertion coverage          | Not ready            | No args, counts, order, tool failure                                                           |
| Semantic evaluation         | Not ready            | Hook only, no context, no timeout                                                              |
| Nondeterminism handling     | Not ready            | Single run                                                                                     |
| Real LLM operation          | Not ready (unproven) | RW-01                                                                                          |
| Vercel integration          | Not ready            | Version pin and reconstructed agent                                                            |
| Custom JS/TS integration    | Preview              | Works with clean stdout and strict JSON                                                        |
| Other languages             | Preview              | Protocol plus fixture only                                                                     |
| Security                    | Not ready            | SEC-01, SEC-02                                                                                 |
| Developer experience        | Preview              | Good failure output; poor startup and schema errors                                            |
| CI                          | Preview              | Exit codes fine; no JUnit; infra misclassified                                                 |
| Performance and scale       | Preview              | Sequential, about 1.1 s fixed cost per SDK scenario                                            |
| Release and compatibility   | Not ready            | No tags, changelog, license, policy                                                            |
| Documentation               | Preview              | Thorough but stale; claims too strong                                                          |
| Maintenance                 | Preview              | Strong tests and 4-platform CI config; broad surface; one visible git author in recent history |

## OPS-01: About 1.1 s fixed overhead per SDK scenario

- **Severity:** P2. **Confidence:** High on timing and mechanism. **Effort:** 0.5–1 d.
- **Component:** `core/src/execute.ts:374`; `sdk/src/bridge.ts` keeps reading stdin after the terminal.
- **Evidence:** Five-run mean: SDK echo agent 1159 ms; self-exiting starter 41 ms. 40 SDK scenarios: 46.4 s, parent RSS 65 MB. The runner drains until the adapter disconnects or `terminationGraceMs` (1000 ms) expires.
- **Reproduction:** `repro/proto-run.mjs`.
- **Impact:** Most of a deterministic suite's runtime is idle.
- **Solution:** After the terminal, end the child's stdin, then drain to exit. Keeps late-frame detection.
- **Acceptance:** SDK scenario mean below 250 ms on the same machine; late-frame tests still pass.

## OPS-02: Sequential execution only

- **Severity:** P2. **Confidence:** High. **Effort:** 2–3 d. **Depends on:** OPS-01, EC-11.
- **Component:** `core/src/suite.ts:29`.
- **Evidence:** Plain `for` loop; no flag. Large suites with live models will be slow.
- **Reproduction:** Run any multi-scenario suite.
- **Impact:** Repeats multiply wall time.
- **Solution:** `--concurrency`, default 1, ordered results. Or rely on the Vitest route.
- **Acceptance:** Deterministic results and artifacts at concurrency 4.

## OPS-03: Releases are not traceable or compatibility-managed

- **Severity:** P2. **Confidence:** High. **Effort:** 2–3 d.
- **Component:** release process, schemas.
- **Evidence:** No tags or changelog; `main` carries version `0.1.1` with code that differs from npm `0.1.1`; publish does not require the platform matrix; schemas use `additionalProperties: false` with `schemaVersion: "1"` and no statement of what may be added within `causign/1`.
- **Reproduction:** [Current state](CURRENT_STATE.md) comparison.
- **Impact:** Users cannot tell what a version contains. New assertion types (EC-04) need a defined rule for older runners and adapters.
- **Solution:** Tags, changelog, version bump on change, written protocol and artifact compatibility policy, one old-adapter compatibility test.
- **Acceptance:** A tag per release; CI fails when published sources change without a bump.

## OPS-04: Report history can omit the newest runs

- **Severity:** P2 (delegated reviewer proposed P1; requires more than 1000 runs). **Confidence:** High. **Effort:** 0.5 d.
- **Component:** `cli/src/report/repository.ts:142`.
- **Evidence:** Truncates in directory order **before** sorting (auditor code read). Reviewer reproduced with 1005 runs: the newest was missing. Selecting an older report as fallback is by code only.
- **Reproduction:** Create 1005 result directories and list.
- **Impact:** A stale verdict can be read as current after `run --open`.
- **Solution / acceptance:** Sort names, then slice; always include the selected report.

## OPS-05: One file over 1 MiB aborts discovery

- **Severity:** P2. **Confidence:** High. **Effort:** 0.5 d.
- **Component:** `runtime/src/scan.ts:142`.
- **Evidence:** Reviewer reproduced with a large PNG; auditor confirmed the throw by code.
- **Reproduction:** Add a file of 1048577 bytes next to a valid agent definition and run `discover`.
- **Impact:** Typical repositories yield no candidates.
- **Solution / acceptance:** Skip with a diagnostic; other candidates still listed.

## OPS-06: Claude adapter accepts exactly one CLI version

- **Severity:** P2. **Confidence:** High. **Effort:** 1–2 d.
- **Component:** `adapter-claude-code/src/probe.ts`.
- **Evidence:** String equality with `2.1.284` (auditor). Reviewer's machine had `2.1.333`.
- **Reproduction:** Probe with any other version.
- **Impact:** Unusable after a routine CLI update.
- **Solution:** Prefer removal from the default CLI (see roadmap). If kept: tested range, still fail closed.
- **Acceptance:** Decision recorded; no default dependency on a single version.

## OPS-07: Large Claude agent definitions cannot spawn

- **Severity:** P3. **Confidence:** High (reviewer reproduced `ENAMETOOLONG`; not rerun). **Effort:** 0.5 d.
- **Component:** `adapter-claude-code/src/launch.ts`.
- **Evidence / reproduction:** 40,000-character definition body passed through argv.
- **Impact:** Late failure on Windows.
- **Solution / acceptance:** Reject at preparation with a clear message.

## Blockers versus later

**Before anyone external relies on a verdict:** EC-01, EC-13, EC-16, SEC-01, SEC-02.
**Before recommending adoption:** DX-01–05, EC-02–12, EC-17, EC-18, SEC-03–05, POS-01, RW-01.
**Can wait:** OPS-01–07, remaining P2/P3.

## Independent adversarial review

1. **Codex** (`codex exec`, read-only sandbox) was tried first. Its Windows sandbox rejected the file reads, so it reviewed nothing and endorsed nothing. The sandbox was not relaxed.
2. **Fallback:** a fresh subagent without the auditor's context checked source and ran code. It found no wrong file:line reference among those it sampled. It did not rerun the SEC-01 or SEC-02 reproductions, developer-experience checks, dependency audits or competitor claims.

| Objection                                                                                           | Resolution                                                                                                                      |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Missed: Vercel hides rejected tool requests                                                         | Accepted after reproduction: EC-16, P0                                                                                          |
| Missed: error mocks, post-return calls, effect-then-throw, all-skipped suite, unused approval rules | Accepted after reproduction: EC-17, 18, 19; additions to EC-13 and EC-01                                                        |
| EC-01 fix not implementable as written                                                              | Accepted; confirmed at `lifecycle.ts:241`; rewritten and re-estimated                                                           |
| EC-03 and EC-07 fixes ignore closed schemas and SDK limits                                          | Accepted; confirmed payload schemas are closed; rewritten                                                                       |
| EC-02, 03, 05, 07 inflated as P0                                                                    | Accepted: each is a footgun, missing feature or mislabel. Now P1                                                                |
| Reduced milestone sum wrong (stated 12–18) and inconsistent with its acceptance                     | Accepted: arithmetic error. Roadmap re-estimated                                                                                |
| V3 and V6 asserted on an unregistered tool                                                          | Accepted; fixture fixed, rerun, same results                                                                                    |
| Coverage gaps and design limits labelled as false passes                                            | Accepted; relabelled                                                                                                            |
| Missing finding fields                                                                              | Partly: missing Impact and paths added; a stated convention covers implicit Description and Dependencies, not a full retemplate |
| Token budgets and ordered mocks lack demand                                                         | Accepted: gated                                                                                                                 |
| Extra finish reasons pass                                                                           | Recorded as reviewer-reported                                                                                                   |

## Not measured

Memory under large traces, suites above 40 scenarios, runs longer than a minute, artifact growth over time, Linux and macOS behavior, long-running agents (default scenario timeout is 30 s and can be raised per scenario).
