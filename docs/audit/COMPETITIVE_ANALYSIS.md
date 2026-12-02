# Competitive analysis

Checked 2026-12-01 from public web sources. No competitor tool was installed or run.

**Reliability:** rows come from a delegated web research pass that relied largely on page and search summaries. The auditor spot-checked only: the Promptfoo deterministic-assertions page (lists `trajectory:tool-used`, `tool-args-match`, `tool-sequence`, `step-count`), Promptfoo `trajectory.ts` (throws when no trace data is available), and the Pydantic agentic-evaluators page (names `ToolCorrectness`, `TrajectoryMatch`, `ArgumentCorrectness`, `MaxToolCalls`). **U** means unverified, not absent. Verify primary sources before publishing any "X cannot" statement.

| Tool                   | Tool assertions                       | Tool mocking               | Approval testing                                                  | Repeats / gate           | Source                                                                                                                                                                                                                            |
| ---------------------- | ------------------------------------- | -------------------------- | ----------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Promptfoo              | Used, args, sequence, steps           | Partial (one provider)     | U                                                                 | Yes                      | [assertions](https://www.promptfoo.dev/docs/configuration/expected-outputs/deterministic/), [CLI](https://www.promptfoo.dev/docs/usage/command-line/), [agents provider](https://www.promptfoo.dev/docs/providers/openai-agents/) |
| DeepEval               | Names, args, order                    | U                          | U                                                                 | Yes (Python flag)        | [metric](https://deepeval.com/docs/metrics-tool-correctness), [flags](https://deepeval.com/docs/evaluation-flags-and-configs)                                                                                                     |
| Braintrust             | Calls, order, budgets                 | U                          | U                                                                 | Trials; custom gate      | [code evals](https://docs.braintrust.dev/evaluate/custom-code), [CI](https://docs.braintrust.dev/evaluate/run-in-ci.md)                                                                                                           |
| LangSmith / agentevals | Trajectory match modes, args          | Partial (LangChain)        | Runtime guidance                                                  | Repeats; gate U          | [agentevals](https://github.com/langchain-ai/agentevals), [pytest](https://docs.langchain.com/langsmith/pytest)                                                                                                                   |
| Phoenix                | LLM judges for tool use               | U                          | U                                                                 | Yes                      | [metrics](https://arize.com/docs/phoenix/evaluation/pre-built-metrics), [CI](https://arize.com/docs/phoenix/datasets-and-experiments/how-to-experiments/eval-ci-with-pytest)                                                      |
| Inspect AI             | Custom scorers (built-in U)           | U                          | Runtime approval policies                                         | Epochs; limits           | [approval](https://inspect.aisi.org.uk/approval.html), [options](https://inspect.aisi.org.uk/options.html), [agent bridge](https://inspect.aisi.org.uk/agent-bridge.html)                                                         |
| Pydantic Evals         | Correctness, trajectory, args, limits | Model and toolset override | Partial                                                           | Repeats                  | [agentic](https://pydantic.dev/docs/ai/evals/evaluators/agentic/)                                                                                                                                                                 |
| vitest-evals           | Tool-call helpers and judge           | Record/replay              | U                                                                 | Repeats, CI minimum rate | [repo](https://github.com/getsentry/vitest-evals)                                                                                                                                                                                 |
| Vitest / pytest        | Write your own                        | Native mocking             | Write your own                                                    | Repeat; pass-rate varies | [Vitest](https://vitest.dev/api/test)                                                                                                                                                                                             |
| AI SDK                 | Write your own                        | Mock models                | Runtime `toolApproval`                                            | U                        | [testing](https://ai-sdk.dev/docs/ai-sdk-core/testing), [tools](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling)                                                                                                       |
| OpenAI Agents SDK      | Write your own                        | Scripted model             | Python recipe for no execution before approval or after rejection | U                        | [testing](https://openai.github.io/openai-agents-python/testing/)                                                                                                                                                                 |

Market changes reported by the research pass (not independently verified): OpenAI announced acquiring [Promptfoo](https://promptfoo.dev/blog/promptfoo-joining-openai) (still MIT); [Dynatrace](https://dynatrace.com/news/blog/dynatrace-completes-acquisition-of-arize) completed acquiring Arize (Phoenix remains open); [Evalite](https://github.com/mattpocock/evalite) was archived.

## POS-01: Core agent assertions are behind established tools

- **Severity:** P1. **Confidence:** Medium-High. **Component:** product positioning (`README.md`) and `core/src/assertions/`.
- **Description:** Argument, sequence and count checks are available elsewhere and absent here. Scoring, judges, datasets and comparison are far more developed elsewhere.
- **Evidence:** Table and spot checks; EC-04.
- **Reproduction:** `ops bad` acceptance run.
- **Impact:** A user comparing feature lists has no reason to pick Causign for "agent evaluation".
- **Solution:** Do not compete as an evaluation platform. Close EC-04 and interoperate for scoring.
- **Acceptance:** README positioning claims only what is differentiated, with the table below.
- **Effort:** Positioning 1 d; engineering is EC-04. **Depends on:** EC-04.

## What is distinctive

No reviewed tool was seen to combine all of these. That is "not seen in what was read", not proof of uniqueness.

| Property                                                                      | Current strength                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requested, executed, mocked, rejected and approval as separate recorded facts | Real; parts exist in Inspect, AI SDK and Pydantic                                                                                                                                                                                                                                     |
| Absence in an incomplete trace never proves a negative                        | Real for malformed or interrupted streams, but **violated today** by the Vercel adapter and post-return calls (EC-16, EC-18). Promptfoo rejects missing trace data, but the research pass saw no completeness check for partial traces. Pydantic also documents missing-span cautions |
| Capability negotiation with `INCOMPATIBLE`                                    | Real; not seen elsewhere                                                                                                                                                                                                                                                              |
| Language-neutral lifecycle protocol over stdio                                | Real; Promptfoo `exec:` and Inspect's bridge are language neutral in other ways                                                                                                                                                                                                       |
| Runner-owned static mocks                                                     | Real but fail open today (EC-01)                                                                                                                                                                                                                                                      |

These matter only if the assertions on top are expressive and the defaults are safe. Today neither is true.

The target positioning below is not claimable until EC-01, EC-16 and EC-18 are closed.

## Positioning options

| Position                                              | Verdict                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Agent evaluation platform                             | No. Too far behind, crowded, consolidating                                                                                                                               |
| Security evidence                                     | No. Unsigned self-report (SEC-04)                                                                                                                                        |
| Execution verification                                | Only for instrumented calls; the word overpromises                                                                                                                       |
| **Behavioral contract testing for tool-using agents** | **Yes.** "Prove in CI which instrumented tools your agent called, with what, in what order, with side effects mocked fail-closed, and never pass on incomplete evidence" |

## First adopters

TypeScript teams whose agents perform consequential actions (refunds, deployments, ticket changes), run their own tool loop, and want local CI without a hosted service. Not yet: Python-first teams (native tools exist), RAG-quality teams, teams needing dashboards.

## Barriers

License (DX-01), rewrite requirement (DX-03), version pin (DX-02), expressiveness (EC-04), no repeats (EC-11), no ecosystem.

## Integrate, do not build

- Judges and RAG metrics: evaluator recipe over `autoevals`, DeepEval or similar.
- Test runner ergonomics: consider a `runScenario` helper usable inside Vitest, which gives filtering, reporters, parallelism and repeats for free. Core already exports `runScenario`; all audit repros used it. This is cheaper than growing the CLI.
- Observability: export or import OpenTelemetry later, only on demand.

## Keep out of scope

Hosted dashboards, datasets, prompt management, tracing backends, sandboxing, attack catalogues, price tables, adapters for every framework, driving proprietary coding-agent CLIs.
