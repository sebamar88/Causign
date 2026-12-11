# Roadmap to v0.3.0

Order is by what can make a `PASS` or a release wrong, then by user value and cost. Estimates are working days and uncertain. **Nothing here is authorized yet.**

## Implementation status

2026-12-02: the owner authorized steps 1 and 2. They were merged in PR #13 and are released as [0.2.2](../../release-0.2.2.md).

| Finding       | State                                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-09, V3-09 | publish calls the acceptance workflow, packs without rights, publishes in a separate job; actions pinned. Passed on GitHub; the npm publish step itself runs first with 0.2.2 |
| AUD-04        | Node 22 jobs added on Linux and Windows. Suite passed locally on 22.23.5, Windows                                                                                             |
| V3-01, V3-04  | fixed, with tests                                                                                                                                                             |
| V3-02, V3-11  | fixed: output is read until the process ends; exit problems are diagnostics, status unchanged                                                                                 |
| V3-03, V3-05  | fixed, with tests                                                                                                                                                             |
| V3-07, AUD-10 | examples pass `tools`; broken reference removed                                                                                                                               |
| AUD-01        | public claims reworded only in 0.2.2; binding is implemented, unreleased (below)                                                                                              |

2026-12-03: the owner approved [the approval binding design](../../designs/2026-12-03-approval-binding.md). Implemented, unreleased:

| Finding | State                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V3-08   | version rule in [protocol v1](../../protocol-v1.md#version-rule); plans, traces and results record `metadata["causign.version"]`                        |
| AUD-01  | `toHaveBeenApprovedBeforeExecution()`, `requestToolApproval` and `callTool(..., { approval })`, capability `observe.approvalBinding`; with tests        |
| AUD-02  | a request made after `run.completed` gives `ERROR` (`late-request`), [design](../../designs/2026-12-03-late-requests.md); direct effects stay invisible |

Behavior changes to name in release notes: a run that passed while its agent kept calling tools now ends `ERROR`; **breaking:** `AgentContext` gains a required `requestToolApproval` method, so hand-written implementations of that interface, such as test doubles, no longer compile; an agent gets one grace period (1 s) instead of two to exit after its run; `console.log` stays redirected after `serveAgent` returns, so use matching SDK and CLI versions; `times: { min: 0 }` and replayed plans without assertions are now `ERROR`.

2026-12-10: steps for 0.3.0 are implemented on `release/v0.3.0`, unreleased.
Current state per finding is in the [release report](RELEASE_REPORT.md).

## Step 0: owner actions, no code

Re-run the failed macOS job on `665ff19`; set npm packages to disallow tokens; decide on the `0.1.x` advisory and deprecations; tag `v0.2.0` (`495e932`) and `v0.2.1` (`665ff19`).

## Step 1: release gate (before the next publication), 2 d

AUD-09, V3-09, then AUD-04 (Node 22 job).

## Step 2: 0.2.2 correctness patch, 4-5 d

| Order | Item                                                                    | Finding               |
| ----- | ----------------------------------------------------------------------- | --------------------- |
| 1     | Read evidence until the process has ended                               | V3-02, V3-11          |
| 2     | Same rules for replay as for scenarios                                  | V3-01                 |
| 3     | Reject assertions that cannot fail                                      | V3-04                 |
| 4     | Redact decoded broken frames                                            | V3-03                 |
| 5     | Show why a run failed                                                   | V3-05                 |
| 6     | Examples with `tools`; reword approval claims; fix the broken reference | V3-07, AUD-01, AUD-10 |

Each starts with a failing test. Item 1 changes a public interface and should be designed first.

## Step 3: 0.3.0

| Order | Item                                            | Why                                   | Days | Compatibility      |
| ----- | ----------------------------------------------- | ------------------------------------- | ---- | ------------------ |
| 1     | Protocol and artifact version rule (V3-08)      | prerequisite for any new field        | 1    | defines it         |
| 2     | Approval bound to one action (AUD-01)           | largest gap against the product claim | 6-8  | additive, gated    |
| 3     | Tracked handler work (AUD-02)                   | closes the common late-call case      | 2    | opt-in             |
| 4     | Nothing judged is not success (AUD-03)          | CI trust                              | 0.5  | breaking exit code |
| 5     | Environment allowlist, redaction rules (AUD-06) | secrets                               | 2    | opt-in             |
| 6     | Model response record and replay                | deterministic adapter tests (AUD-05)  | 4-5  | additive           |
| 7     | `vitest` upgrade, `.not` types, DX polish       | AUD-07, V3-06, V3-13                  | 2    | none               |

## The candidate priorities, reassessed

| Candidate                     | Verdict                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| 1. Approval binding           | Keep first among features; behind the 0.2.2 fixes, which are cheaper and are false passes |
| 2. Lifecycle correctness      | Split: runner-side drain moves to 0.2.2; handler-side tracking stays in 0.3.0             |
| 3. Record and replay          | Keep; it also feeds item 4 without recurring cost                                         |
| 4. Hosted provider validation | After recording exists; needs a spending authorization                                    |
| 5. Repeated evaluations       | Later (0.4). Needs 3 and 4, and a report format; see TESTING_REVIEW.md                    |
| 6. GitHub Action              | Later. `npx @causign/cli run` already works in CI                                         |
| 7. Interactive documentation  | Drop for now. Fix wording and examples                                                    |

Not on the roadmap: hosted dashboards, observability features, more adapters, a sandbox.

## Decisions needed from the owner

1. Authorize steps 1 and 2.
2. Accept the exit-code change for runs that judge nothing.
3. Approve a design for approval binding before code.
4. Whether `0.2.x` needs a published note about V3-01 and V3-02.
