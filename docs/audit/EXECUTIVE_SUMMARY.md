# Executive summary

> **Update:** the five P0 findings are fixed in the working tree (not committed or released). The assessment below describes `0.1.1`. See the [remediation record](REMEDIATION.md) and the reassessed [roadmap](IMPLEMENTATION_ROADMAP.md#reassessment-after-the-p0-sprint).

Audit of `main` `230e249` and npm `0.1.1`, 2026-12-01.

## Bottom line

Causign is a **well-built developer preview, not a production testing tool**. Its protocol layer rejects broken evidence reliably. Its assertions and defaults let clearly wrong agent behavior pass, two defects put users' secrets or machines at risk, and it has never been shown working with a real model.

The repository is healthy by its own measures: 451 tests passed (1 skipped), 85% line coverage, lint, format, generated-contract and packed checks passed. Those tests do not ask whether a misbehaving agent fails.

## Most serious findings

| ID     | P0 finding                                                                                               |
| ------ | -------------------------------------------------------------------------------------------------------- |
| EC-01  | A mistyped mock name runs the real tool; the test passes                                                 |
| EC-13  | Instrumentation makes successful real tools throw after the effect                                       |
| EC-16  | Vercel: a model's invalid or unregistered tool request leaves no tool event, so "never requested" passes |
| SEC-01 | `agent.env` values are written to plan artifacts and printed by `inspect`                                |
| SEC-02 | On Windows, a planted executable in a project directory can run                                          |

If you passed real keys through `agent.env` and shared logs or artifacts, rotate them.

Leading P1 blockers: empty scenarios and misspelled forbidden names pass (EC-02, 03); approvals are not tied to actions (EC-05); provider 429 reads as a behavior failure (EC-07); error mocks and post-return calls give wrong results (EC-17, 18); no license (DX-01); Vercel adapter will not install beside current `ai` and rebuilds your agent (DX-02, 03); no argument, order or count assertions (EC-04); `console.log` breaks runs and startup errors hide their cause (DX-04, 05); no repeats (EC-11); no real-LLM evidence (RW-01).

## Verdict

**1. Does it solve a real engineering problem?**
The problem is real: final-text checks miss wrong, duplicated or unauthorized actions. Causign solves a small part today: whether a named instrumented tool was called, ran, was mocked or was rejected. It does not yet check arguments, counts or order. Demand for Causign specifically is **not established**; the audit found no external-user evidence and did not check repository adoption metrics.

**2. Can an external developer use it today?**
For a small custom JavaScript agent, yes, as an experiment. For an existing Vercel AI SDK application, generally no. Legally, an organization should not until there is a license.

**3. Can its results be trusted?**
A `FAIL` on a deterministic assertion over a completed run is explainable and evidence-linked, though it may be an infrastructure failure (EC-07) or a correct error mock (EC-17). A `PASS` should **not** be trusted as a safety statement: it means only that the listed name-level assertions held over what the adapter reported.

**4. Most important technical limitations?**
Fail-open and vacuous defaults; name-only assertions; uncorrelated approvals; infrastructure and behavior conflated; evaluator blind to inputs and tool results; one run per scenario; cooperative self-reported evidence; no streaming or handoffs.

**5. Shortest path to a credible demonstration?**
First ship the two security fixes and a license. Then the reduced Milestone 1 (estimated 28–43 engineer-days): fail-closed mocking, complete request recording, argument/count/order assertions, correct tool values and error classification, instrumentation of the user's own Vercel call, and a published repeated live run that catches a planted regression. Full Milestone 1 is estimated at 35–55 days. See the [roadmap](IMPLEMENTATION_ROADMAP.md).

**6. What must change before recommending production CI use?**
All P0 and P1 findings closed, plus Milestone 2 acceptance: outside developers integrating unaided, redaction, traceable releases, compatibility policy, trusted publishing. Even then it is a test tool, never a runtime safety control.

**7. What should we deliberately avoid?**
Sandbox, "security certification", hosted dashboards, datasets, tracing backend, own LLM judges or RAG metrics, price tables, attack catalogues, per-framework adapters on speculation, more coding-agent CLI integrations, advanced statistics.

**8. Continue, reposition or simplify?**
**Continue, reposition and simplify, with a stop gate.** Position it as _behavioral contract testing for tool-using agents_: local CI, fail-closed mocks, no pass on incomplete evidence (goals: not claimable until EC-01, EC-16 and EC-18 are closed). Drop "security evidence" and the broad "evals" claim. Freeze and decouple discovery and native adapters. If Milestone 2 cannot get a few outside developers to adopt it, stop, or move the useful semantics (lifecycle evidence, incomplete-trace rule, fail-closed mocks) into a library for Vitest or an existing evaluation tool. Established tools already cover much of the assertion surface ([analysis](COMPETITIVE_ANALYSIS.md)).

## Readiness

| Dimension                                                                                                                         | Rating    |
| --------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Protocol and trace validity                                                                                                       | Usable    |
| Starter, custom JS/TS, other languages, DX, CI, performance, docs, maintenance                                                    | Preview   |
| Assertion correctness and coverage, semantic evaluation, nondeterminism, real-LLM operation, Vercel, security, release management | Not ready |

Criteria and evidence: [production readiness](PRODUCTION_READINESS.md).

## Independent review

Codex could not read files in its sandbox and reviewed nothing. A fresh skeptical subagent found a missed P0 (EC-16), four other missed defects, an arithmetic error in the first milestone estimate, unworkable proposed fixes and four inflated severities. The corrections are applied and [recorded](PRODUCTION_READINESS.md#independent-adversarial-review). The revised documents were not reviewed a third time.

## Limits of this audit

No real provider was tested through Causign. One accidental, unrelated prompt reached the installed Claude CLI during a security control run ([disclosure](REAL_WORLD_VALIDATION.md)). Execution was Windows-only. The report UI was not opened in a browser. GitHub CI history was not accessible. Competitor information is mostly unexecuted desk research with a few spot checks. Some secondary findings rest on a delegated reviewer and are labelled.

## Documents

[Current state](CURRENT_STATE.md) · [Capability matrix](CAPABILITY_MATRIX.md) · [Evaluation correctness](EVALUATION_CORRECTNESS.md) · [Security](SECURITY_REVIEW.md) · [Developer experience](DEVELOPER_EXPERIENCE.md) · [Real-world validation](REAL_WORLD_VALIDATION.md) · [Competitive analysis](COMPETITIVE_ANALYSIS.md) · [Production readiness](PRODUCTION_READINESS.md) · [Roadmap](IMPLEMENTATION_ROADMAP.md) · [Reproductions](repro/README.md)
