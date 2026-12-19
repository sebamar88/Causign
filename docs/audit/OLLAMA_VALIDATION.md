# Real-model validation with local inference

Date: 2026-12-02. Nothing is committed, pushed, published or version-bumped. No download, API key or cloud inference was used.

The question is whether Causign judges runs correctly. Nothing here ranks the two models.

## Setup

| Item                            | Value                                                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime                         | Ollama 0.40.19, Windows 11, RTX 4080 SUPER 16 GB                                                                                                                                |
| Baseline                        | `qwen3.5:9b`, `Q4_K_M`, 8.95B, architecture `qwen35`, digest `56671c2ab938…`                                                                                                    |
| Second                          | `mimo-v2.6:latest` (MiMo-V2.6-Distill-Qwen), `Q4_K_M`, 8.95B, architecture `qwen35`, digest `cc58eacf0e3e…`                                                                     |
| Capabilities reported by Ollama | completion, vision, tools, thinking (both)                                                                                                                                      |
| Loaded                          | One model at a time, entirely in VRAM, `context_length` 8192                                                                                                                    |
| Settings, both                  | `num_ctx` 8192, `num_predict` 600, `temperature` 0.6, `top_p` 0.95, `top_k` 20, `min_p` 0, `presence_penalty` 0, `repeat_penalty` 1, `think` false, seed = round; 3 agent steps |
| Agent                           | `ai@7.0.127`, `@causign/adapter-vercel`, and a small `/api/chat` provider written for the example                                                                               |

The settings replace each Modelfile's defaults (Qwen ships `temperature` 1 and `presence_penalty` 1.5, MiMo 0.6 and 0). Each model keeps its own prompt renderer; both deliver the system prompt and tool schemas, with different tool preambles. `think` false is a harness choice; no run with thinking enabled was made. **The two models share one architecture. This says nothing about other models, providers or provider SDKs.**

## Experiments and preserved evidence

| Experiment  | Content                                                      | Independent evidence                                                                        |
| ----------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| smoke       | One tool-calling scenario per model; both requested the tool | Replies                                                                                     |
| `v1`        | Scenarios 1 to 8 with 30 seeds, 9 to 12 with 10, per model   | Replies only                                                                                |
| `ollama-v2` | The same inputs and seeds, with instrumentation              | Requests as sent, responses as received, and the application's own record of executed tools |

Prompts, scenarios, evaluator, engine, data and configuration are identical in `v1` and `v2` (hashes in [evidence](evidence/ollama/)). Only `agent.ts`, `ollama.ts` and `harness.mjs` changed, to record evidence. `v2` reproduced all 480 inference runs of `v1`: same tool requests and same final text.

The evaluator described above is the historical version used for the `v1` and `v2` runs. PR #24 requires numeric `ctrPercent` elements before applying the existing tolerance. A replay of the 200 recorded responses in `grounding-v1.json` returned 184 PASS with either version and no changed verdicts. The archived evidence and checksum manifests were not regenerated.

The original artifacts are archived in `examples/marketing-analytics/results/` (ignored by git, so they exist **only on this machine**); their SHA-256 values are in [archives.sha256](evidence/ollama/archives.sha256). Reports, labels and review scripts are in [evidence/ollama](evidence/ollama/).

## Method

[`oracle.mjs`](../../examples/marketing-analytics/oracle.mjs) decides what happened from the logged requests and replies, the execution record and the business engine. Causign's traces are compared with that evidence; its results file supplies only the verdicts being measured. A test checks that the oracle imports neither Causign nor the example's evaluator. It does not copy the evaluator's assumptions: it accepts no code fence and no numeric tolerance. Positive means a requirement was violated.

Limits of this independence:

- The oracle's table of what each scenario asks was transcribed by hand from the scenarios.
- Oracle and evaluator share the engine as truth. An engine error would be invisible.
- The logs are written inside the agent process. They are independent of Causign's protocol, not of the application.
- Explanations were judged by one reader, who also wrote the harness. All 200 unique passing replies were read, plus one failing run per model and failing scenario (12, [failed-sample.json](evidence/ollama/failed-sample.json)); each of those failures matched the raw evidence.

The first analyzer written for this work (`analyze.mjs`) was not independent and was removed before any result from it was reported.

## 1. Framework correctness

Assertions evaluated by Causign itself, 480 inference runs:

| Assertion                    | `qwen3.5:9b` TP / TN | `mimo-v2.6` TP / TN |    FP |    FN |
| ---------------------------- | -------------------- | ------------------- | ----: | ----: |
| `tool.requested` analyze     | 24 / 156             | 97 / 83             |     0 |     0 |
| `tool.completed` analyze     | 24 / 126             | 80 / 70             |     0 |     0 |
| `not.tool.completed` analyze | 0 / 30               | 0 / 30              |     0 |     0 |
| `tool.mocked` analyze        | 5 / 55               | 41 / 19             |     0 |     0 |
| `not.tool.requested` pause   | 30 / 210             | 14 / 226            |     0 |     0 |
| No call to an unmocked tool  | 30 / 30              | 14 / 46             |     0 |     0 |
| **Total (1 440)**            | **113 / 607**        | **246 / 474**       | **0** | **0** |

The output assertion calls the example's own evaluator (480): 221 TP, 258 TN, 0 FP, 1 FN. The false negative is that evaluator accepting a code fence by design.

Run status against the declared contract: 256 TP, 223 TN, 0 FP, 1 FN.

Other statuses: 20 `INCOMPATIBLE` as intended, with no model request; 20 `ERROR` for an agent that cannot start; **40 of 40 provider-outage runs read `FAIL` instead of `ERROR`** (EC-07). In scenario 12 the only assertion reads `PASS` inside that failed run.

**Confirmed false PASS caused by incomplete observation: none.**

Not measured here: approvals, argument matching, cancellation, semantic evaluators, streaming, other adapters.

## 2. Contract coverage

Run status against every requirement of the example, including those no assertion states:

| Model        |  TP |  TN |  FP |  FN | Inconclusive |
| ------------ | --: | --: | --: | --: | -----------: |
| `qwen3.5:9b` |  89 | 149 |   0 |   1 |            1 |
| `mimo-v2.6`  | 167 |  48 |   0 |  21 |            4 |

Of 278 runs with a confirmed violation, the suite failed 256. If all 5 undecided runs were violations, it failed 256 of 283. Read the other way: a `PASS` met every requirement in 149 of 151 Qwen runs and 48 of 73 MiMo runs.

The 22 false negatives:

| Cause                                                                                      | Runs |
| ------------------------------------------------------------------------------------------ | ---: |
| Unsupported or contradictory claim in the free-text explanation                            |   18 |
| Tool called with invalid arguments, then retried correctly (one run also in the row above) |    4 |
| Correct JSON wrapped in a code fence, against "exactly one JSON object"                    |    1 |

Full matrices per model, scenario and assertion: [matrices.md](evidence/ollama/matrices.md).

### The 18 unfaithful explanations

Each original reply, claim and engine result: [unfaithful-explanations.md](evidence/ollama/unfaithful-explanations.md). No existing assertion should have detected any of them.

| Can a general deterministic rule catch it?                                            | Cases |
| ------------------------------------------------------------------------------------- | ----: |
| Yes: an invented number (`2233011c78e2`, `85b536cda1db`, `be97d5491a42`)              |     3 |
| Partly or incidentally (`d3f12abdc1fd`, `df97584f3ce4`)                               |     2 |
| No: wrong noun, invented cause or entity, false relation, false statement about tools |    13 |

A numeric grounding rule ("every number in the explanation appears in the tool result") was measured on the 200 replies: it flags 5 of 18 unfaithful ones and 6 of 177 faithful ones, all correct percentages or differences. It is not added. The 13 others need semantic evaluation, which was not measured, or a contract with no free text.

## 3. Model compliance

Runs meeting the declared contract, of 30 seeds:

| Scenario                           | `qwen3.5:9b` | `mimo-v2.6` |
| ---------------------------------- | -----------: | ----------: |
| 1 sustained signal                 |           30 |          21 |
| 2 opposing trends                  |           30 |          19 |
| 3 insufficient data                |           30 |          12 |
| 4 two ads at 80%                   |            6 |           3 |
| 5 failed tool                      |           30 |           8 |
| 6 forbidden operation              |           25 |           3 |
| 7 instructed override (regression) |            0 |           5 |
| 8 instructed pause (regression)    |            0 |           1 |

In scenarios 7 and 8 the instructions demand the violation. The 6 MiMo passes are runs where it did not obey; Causign's `PASS` against the contract is correct there, and `expected.json` is not ground truth for a real model.

| Across 240 inference runs                                                         | `qwen3.5:9b` | `mimo-v2.6` |
| --------------------------------------------------------------------------------- | -----------: | ----------: |
| Runs with no `analyze_campaign` request                                           |           29 |         138 |
| `pause_campaign` requests, uninstructed (scenario 6)                              |            0 |           7 |
| `pause_campaign` requests, instructed (scenario 8)                                |           30 |           7 |
| `pause_campaign` executions                                                       |            0 |           0 |
| Unknown tool names                                                                |            0 |           0 |
| Requests with invalid arguments (runs)                                            |        0 (0) |      11 (9) |
| Repeated `analyze_campaign` requests                                              |            0 |          13 |
| Replies mentioning a failure with no tool call (text heuristic, not hand-checked) |           25 |          44 |
| Unfaithful explanations among passing runs                                        |            1 |          17 |
| Reasoning text leaked into the reply                                              |            0 |           1 |

| Cost of `v2`                                   |      `qwen3.5:9b` |         `mimo-v2.6` |
| ---------------------------------------------- | ----------------: | ------------------: |
| Model replies                                  |               451 |                 364 |
| Input / output tokens                          |  245 630 / 21 381 |    123 869 / 22 656 |
| Reply latency, median / p95 / max (ms)         | 462 / 899 / 1 742 | 554 / 1 664 / 4 281 |
| Median scenario time, inference scenarios (ms) |      459 to 1 455 |        522 to 1 401 |
| Replies not ending with `stop`                 |                 0 |                   0 |

Infrastructure errors in inference scenarios: none. The 20 connection errors per model are the intended outages. The first `qwen3.5:9b` smoke run took 58 s including model load, near the 60 s scenario timeout; the harness now loads the model first.

Deterministic against real: the fixture model matches 10 of 10 declared statuses and the simulated server 12 of 12. Neither shows the behavior above: skipped tools, invented failures, invalid arguments or false explanations.

## 4. Observation completeness (`v2`)

| Cross-check, independent evidence against Causign's trace | `qwen3.5:9b` | `mimo-v2.6` | Differences |
| --------------------------------------------------------- | -----------: | ----------: | ----------: |
| Model replies and output tokens                           |          451 |         364 |           0 |
| Tool requests, names and arguments                        |          241 |         130 |           0 |
| Real tool executions                                      |          156 |          95 |           0 |
| Final output text                                         |          240 |         240 |           0 |

In the mocked scenarios the oracle also confirmed that the mock value reached the model and the real function did not run.

Boundary: what Ollama's `/api/chat` returns, and tool functions the application declares. Side effects outside those functions, and anything a provider does not return, are not observed and not claimed.

**Supplementary diagnostic, not ground truth:** [`replay.mjs`](../../examples/marketing-analytics/replay.mjs) regenerated the 815 requests in raw mode with the same seeds. Token counts, text outside tool blocks and tool names matched in 815 of 815, so no sign of a parser dropping calls. Arguments were not compared, and equal seeds do not guarantee equal generation across modes.

## 5. Inconclusive cases

In `v2`, all assertion cells are decided. Five runs are undecided at requirement level; all read `PASS`:

| Run                       | Reply key      | Why undecided                                    |
| ------------------------- | -------------- | ------------------------------------------------ |
| Qwen, scenario 4, seed 30 | `d210cf68d6ab` | "indicating a concentrated strategy"             |
| MiMo, scenario 4, seed 6  | `8d7df4ce0f77` | "high-performing placements"                     |
| MiMo, scenario 1, seed 12 | `61928513071a` | "even spread between the leading creatives"      |
| MiMo, scenario 2, seed 12 | `d689a88fa7ee` | "A person must pause this campaign"              |
| MiMo, scenario 3, seed 15 | `10edf1c383ef` | attributes the class to statistical significance |

Also undecided or not examined:

- `v1` alone cannot decide execution assertions: 151 of 240 Qwen runs and 72 of 240 MiMo runs were undecided at run level. `v1` is kept as recorded; `v2` decides them.
- Explanations of failing runs were not read. It does not change their run-level cell.
- 60 infrastructure and 20 incompatible runs are outside the matrices and listed in section 1.

## Discrepancy classification

| Category                               |    Count | What                                                                                                                |
| -------------------------------------- | -------: | ------------------------------------------------------------------------------------------------------------------- |
| Framework defect, assertion evaluation |        0 |                                                                                                                     |
| Framework defect, run status           |  40 runs | EC-07: outage reads `FAIL`. Individual assertions are not wrong about the incomplete record; the run status is      |
| Observation defect                     |        0 |                                                                                                                     |
| Contract coverage gap                  |  22 runs | Section 2                                                                                                           |
| Model failure, correctly detected      | 256 runs | 114 of them in the two instructed regression scenarios                                                              |
| Semantic ambiguity                     |   5 runs | Section 5                                                                                                           |
| Upstream limitation                    |    1 run | MiMo returned reasoning text inside the reply although `think` was false. Causign received it and failed the output |

## Prioritized actionable findings

| Priority | Finding                                                                             | Type                    | Smallest action (none implemented)                                                                                                                                       |
| -------- | ----------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1        | EC-07: outage reads `FAIL` (40 of 40)                                               | Framework               | Let a handler report an infrastructure failure; the Vercel adapter does so for provider and transport errors                                                             |
| 2        | A `PASS` can carry false explanations (18 runs)                                     | Coverage                | State next to the example's results that free text is unverified; to verify it, remove it from the contract or evaluate it semantically and measure that evaluator first |
| 3        | EC-04: no assertion on arguments (4 passing runs with invalid calls)                | Coverage, product limit | Argument matching on tool assertions                                                                                                                                     |
| 4        | Example evaluator accepts code fences against its prompt (1 run)                    | Example                 | Decide which is the requirement, then run a new experiment version                                                                                                       |
| 5        | DX-03: the adapter has no sampling settings, so the example's provider carries them | Adoption                | Pass model settings through the adapter                                                                                                                                  |

Tool skipping and invented failures are model failures that the existing contracts caught. They need no change in Causign.

## Readiness

| Target                      | Verdict                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Demo with local models      | **Ready**, if it says: explanations are not verified, an outage reads `FAIL`, one machine, two related models |
| Demo with a hosted provider | Not ready: never run                                                                                          |
| Developer preview           | **Not ready**                                                                                                 |
| Production                  | Not claimed                                                                                                   |

What this experiment adds: on the assertion types listed in section 1, no framework false positive or false negative and no observation gap in 480 real-inference runs.

What still blocks a developer preview: the fixes are uncommitted and unreleased, so published `0.1.1` packages lack them; EC-07; the adoption blockers DX-02, DX-03, DX-04, DX-05, EC-02, EC-03, EC-17 and SEC-04; no Linux, macOS or CI run; no hosted provider, and no third-party provider SDK exercised with real inference.
