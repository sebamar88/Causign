# Implementation roadmap

Not implemented. Effort is estimated in focused engineer-days for someone who knows the codebase. These are judgments with no velocity data behind them; expect the upper bound if the protocol changes ripple into schemas and conformance tests.

Rule for every task: first add the failing adversarial case from `repro/` to the test suite, then fix it.

## Reassessment after the P0 sprint

This section supersedes the milestone scopes and day estimates further down, which are kept for traceability.

### What the sprint showed about effort

| Fix                          | Source lines added (approx.) | Review rounds to acceptance | Defects found in review                               |
| ---------------------------- | ---------------------------- | --------------------------- | ----------------------------------------------------- |
| SEC-02                       | 90                           | 1, then small corrections   | 2                                                     |
| SEC-01                       | 300                          | 3                           | about 12, including 2 regressions introduced by fixes |
| EC-01, EC-13, EC-16 together | 500                          | 3, plus a confirmation      | about 17                                              |

Whole change: about 930 source lines added and about 2,000 lines of tests and fixtures.

Implementation was the smaller part. **Anything that decides what counts as evidence, or what gets rewritten, took repeated adversarial review,** and the first green test run was wrong twice about safety. The sprint was one agent-assisted session and was not measured in engineer-days, so it gives **no basis to confirm or correct the earlier day figures.** They are withdrawn rather than adjusted. Sizes below are relative to the sprint:

- **S**: like SEC-02. One package or two, no protocol change, one review round.
- **M**: like SEC-01. Cross-cutting, expect two or three review rounds.
- **L**: like EC-01 with EC-16. Protocol, SDK and adapter together, expect three or more rounds.

### Objective 1: a narrow demonstration with a real LLM

**No P1 finding other than RW-01 (the demonstration itself) blocks it,** if the demo stays inside these limits:

| Limit                                                                                                                                               | Works around        |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Use `createVercelAdapter` with the pinned `ai@7.0.127`, run from this repository's build                                                            | DX-02, DX-03        |
| Assert only tool requested, executed, blocked, mocked, and output through a custom evaluator. No claims about arguments, order, counts or approvals | EC-04, EC-05, EC-10 |
| Declare mocks, so unmocked tools are blocked                                                                                                        |                     |
| Pair every forbidding assertion with a control run that makes it fail, and check names against the tool set                                         | EC-03               |
| Repeat with a script; exclude provider errors by reading the recorded error                                                                         | EC-07, EC-11        |
| Pass the provider key through `agent.env` (redacted), not the parent environment; inspect artifacts before sharing                                  | SEC-03              |
| Successful-result mocks only; no `console.log` in the agent                                                                                         | EC-12, EC-17, DX-04 |

**Work: S** (demo agent, scenarios, repeat script, written results). **Unverified risk:** that a current provider package works with `ai@7.0.127`. **Needs from the owner:** a provider key and a spending cap. Acceptance: at least 10 trials per scenario, published pass counts, and a deliberately broken prompt or tool change that is caught.

### Objective 2: a developer preview others can adopt

Smallest blocking set:

| Item                                                                                                         | Why it blocks                                                                                                                       | Size              |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| DX-01 license                                                                                                | No legal right to use it                                                                                                            | S, owner decision |
| Release the P0 fixes: one new minor version for all packages, migration notes, tag (minimum slice of OPS-03) | Published `0.1.1` has all five P0s and mixed versions are unsafe                                                                    | S–M               |
| DX-02 AI SDK version range with a floor-and-latest test                                                      | Cannot install in current projects. The request ledger depends on SDK behavior, so each newly allowed version needs the EC-16 tests | M                 |
| DX-04, DX-05 stdout logging and startup errors                                                               | First integration fails without a usable reason                                                                                     | S                 |
| EC-02, EC-12, EC-17                                                                                          | Small defects that give wrong results                                                                                               | S together        |
| EC-07 provider errors and status precedence                                                                  | With live models, outages read as regressions                                                                                       | L                 |
| EC-03, warning form only                                                                                     | A misspelled forbidding assertion passes silently                                                                                   | S                 |
| SEC-04 claim wording and the new positioning                                                                 | Users must know only instrumented calls are covered                                                                                 | S                 |

Ship with documented limits: EC-04, EC-05, EC-06, EC-08–EC-11, EC-18, DX-03, DX-07, SEC-03, SEC-05, POS-01. **Exception:** if the target users already have Vercel applications with their own model calls, DX-03 (**L**) moves into the blocking set. SEC-05 is strongly advised before the release, because the release goes through that pipeline.

### Objective 3: production-grade adoption

Everything in objective 2, plus the remaining P1 findings: EC-04 (**M–L**), EC-05 (**M**), EC-06 (**S**), EC-08, EC-09 (**S**), EC-10 (**M**), EC-11 (**M**), EC-18 (**M**), DX-03 (**L**), SEC-03 (**M–L**, SEC-01 shows redaction needs several review rounds), SEC-05 (**M**), POS-01 (**S**, after EC-04). Also RW-01 evidence, CI results on Linux, macOS and ARM, a compatibility policy, and the outside-developer acceptance test in Milestone 2. Maturity work (concurrency, Python helper, baselines, streaming) stays gated on real demand.

### Order

1. Commit this sprint, get CI green on all four platforms, have the two post-review changes reviewed.
2. Objective 1.
3. Objective 2, releasing the P0 fixes as early as the license allows: published users remain exposed until then.

Discovery, dashboards, and the Claude and Codex integrations stay frozen. This sprint touched them only through the shared Windows executable fix.

## Do first, independent of milestones (3–4 d)

These expose current users now. Ship as a patch release.

1. SEC-01 stop persisting env values; tell users to rotate shared keys.
2. SEC-02 absolute executable resolution.
3. DX-01 license.
4. SEC-04 correct the README claims.

## Milestone 1: Credible real-world demonstration

**Value:** one real LLM agent, tested without known false passes in the demonstrated features, catching a real regression.

**Scope, in order**

| #   | Task                                                                                            | Findings          | Days | Depends on |
| --- | ----------------------------------------------------------------------------------------------- | ----------------- | ---- | ---------- |
| 1   | Reject empty scenarios; deliver mock errors; match error mocks; do not alter tool return values | EC-02, 12, 13, 17 | 3–4  |            |
| 2   | Compatibility rule, then intercept-all fail-closed mocking and unused-rule reporting            | EC-01             | 4–6  |            |
| 3   | Record all requests: Vercel rejected calls and post-return calls                                | EC-16, 18         | 3–6  | 2          |
| 4   | Tool inventory (or warning first)                                                               | EC-03             | 3–5  | 2          |
| 5   | Argument, count, order, tool-failure assertions                                                 | EC-04, 08         | 4–6  |            |
| 6   | Approval correlation and approved-before-execution                                              | EC-05             | 2–4  | 5          |
| 7   | Provider errors as `ERROR`; status precedence; step exhaustion; evaluator timeout               | EC-06, 07, 09     | 5–7  | 2          |
| 8   | Vercel: version range, instrumentation for the user's own call                                  | DX-02, 03         | 6–9  | 3, 7       |
| 9   | `repeat` and `minPassRate`                                                                      | EC-11             | 2–3  | 7          |
| 10  | Live demo: one provider, budget cap, opt-in, published results                                  | RW-01             | 3–5  | 1–9        |

**Total:** 35–55 days.

**Reduced option:** tasks 1, 2, 3, 5, 7, 8, 10 (task 10 then depends only on these; repeat runs come from an external script). **28–43 days.** It does not provide typo protection (EC-03), approval correlation (EC-05) or built-in pass rates. The demo must not claim approval-grant safety, and negative assertions must use names verified against the agent's tool list by hand.

**Out of scope:** Python SDK, streaming observation, judges, baselines, dashboards, concurrency, new adapters, any work on discovery or native adapters.

**Acceptance, both options** (scenarios are rewritten to use new matchers where needed):

- R01, R02, V9, V10, R18a, R18b, R19 give the correct non-green or green result; R10 may stay deferred if the error names the cause; R11–R13 and R20 behave correctly.
- R04, R05, R09, `ops bad` and V2 fail with the new matchers; V3 is not `PASS`; V6 is `ERROR`.
- R08 remains and is documented.
- The demo agent uses its own Vercel call, current `ai` 7.x and non-default call settings.
- At least 10 trials per scenario on a real model, pass rate published, and a deliberately broken prompt or tool change drops below threshold.
- No secret in any artifact.

**Full option only:** R03 fails for a declared inventory; R06 and R07 fail with approval matchers; pass rate is computed by Causign.

**Risks:** protocol changes are broader than expected; live-model variance makes thresholds noisy; AI SDK minor releases change internals the wrapper depends on.

**Done:** a third party can clone, supply their own key, and reproduce the pass and the caught regression.

## Milestone 2: External developer adoption

**Value:** a developer integrates their existing TypeScript agent in under an hour without reading Causign internals.

| #   | Task                                                                                                                                | Findings           | Days |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---- |
| 1   | Startup diagnostics with child stderr; stdout log redirection                                                                       | DX-05, 04          | 2    |
| 2   | TypeScript: consumer tsconfig, export conditions, launch recipe, pnpm                                                               | DX-07, 08          | 3–4  |
| 3   | Evaluator context and minimum score; judge recipe                                                                                   | EC-10              | 2–4  |
| 4   | Env allowlist and redaction                                                                                                         | SEC-03             | 3–4  |
| 5   | Contract error messages; agent-side approval fix or removal                                                                         | DX-10, 06          | 2    |
| 6   | Spike (2 d time box): documented `runScenario` inside Vitest versus new CLI flags; then `--scenario` and JUnit only if still needed | DX-11              | 2–5  |
| 7   | Token budget and ordered mock responses (**only if users ask**; not in total)                                                       | EC-14, 15          | 3–4  |
| 8   | Docs rewrite for one version: existing-agent guide, troubleshooting                                                                 | DX-09              | 2–3  |
| 9   | Tags, changelog, compatibility policy, trusted publishing, dependency updates                                                       | OPS-03, SEC-05, 06 | 5–6  |
| 10  | Three external developers integrate; record friction and fix the top items                                                          |                    | 3–5  |

**Total:** 24–35 days of engineering, excluding waiting for testers and gated task 7. **Depends on:** Milestone 1.

**Out of scope:** hosted anything, Python package, new framework adapters, report viewer features.

**Acceptance:** three people outside the project reach a meaningful failing-then-passing test on their own agent in under 60 minutes, with no maintainer help; clean consumer CI passes on npm and pnpm on Linux, Windows and macOS; `npm audit` has no high advisory.

**Risks:** no external testers available; feedback reveals a different primary integration than Vercel.

**Done:** acceptance met and results recorded in the repository.

## Milestone 3: Production-grade ecosystem

**Value:** teams keep it in required CI for months. **Start only if Milestone 2 produced real users.** Otherwise stop.

| #   | Task                                                                                    | Findings           | Days | Gate        |
| --- | --------------------------------------------------------------------------------------- | ------------------ | ---- | ----------- |
| 1   | Overhead fix and concurrency                                                            | OPS-01, 02         | 3–4  |             |
| 2   | Conformance command for third-party adapters                                            | RW-02              | 3–5  |             |
| 3   | Streaming tool observation                                                              | DX-03              | 4–7  | user demand |
| 4   | Minimal Python helper                                                                   | RW-02              | 5–8  | user demand |
| 5   | Pass-rate comparison against a saved previous result, with model and prompt identifiers | EC-11              | 4–6  | user demand |
| 6   | Report viewer and discovery fixes, or removal                                           | OPS-04, 05; SEC-07 | 2–3  |             |
| 7   | Compatibility test matrix across versions; security policy                              | OPS-03             | 3–4  |             |

**Total:** 24–37 days, partly gated.

**Out of scope:** dashboards, datasets, sandbox, attack catalogue, price tables, statistics beyond pass rate.

**Acceptance:** two or more independent projects run it as a required check for 8 weeks; no unexplained false pass reported; one minor release upgrades them without scenario changes.

**Risks:** competitors close the remaining gap; maintenance load on one maintainer.

**Done:** acceptance met.

## Simplification (decide during Milestone 1, 2–3 d)

Move `runtime`, `adapter-codex`, `adapter-claude-code` and `discover` out of the default CLI dependency tree, mark them experimental and freeze them. Reason: Codex cannot execute, Claude is output-only on one version, and neither tests tool behavior. This also removes most of the SEC-02 and SEC-07 surface and OPS-05–07. SEC-02 still needs fixing for `open-browser` and `taskkill`. Fix OPS-05–07 only if the code stays. Reverse the decision if a real user depends on it.

## Finding coverage

P0: SEC-01, SEC-02 (do first); EC-01, 13, 16 (M1). EC-19 is small and can ride with task 1. P2/P3 items not listed above (SEC-08) belong to the simplification decision.
