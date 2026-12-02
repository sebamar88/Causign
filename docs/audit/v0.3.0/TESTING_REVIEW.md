# Testing review

Baseline: `main` at `665ff19`, Windows 11, Node 26.13.1, pnpm 11.25.0.

## What was run

| Command                                       | Result                                          |
| --------------------------------------------- | ----------------------------------------------- |
| `pnpm build`, `pnpm lint`                     | pass                                            |
| `pnpm check:generated`                        | pass                                            |
| `npx vitest run`                              | 58 files, 654 passed, 1 skipped                 |
| `pnpm test:packed`                            | pass: 8 archives, offline clean consumer        |
| `node scripts/publish-packages.mjs --dry-run` | all versions already published                  |
| `node docs/audit/v0.3.0/repro/run.mjs`        | reproduces the behavior recorded in FINDINGS.md |

Coverage was not measured; it would not answer whether a `PASS` is right.

## Judgment

The suite is strong where the code was recently hardened: tool argument, count and order contracts have real negative cases (`tests/acceptance/ec04-tool-contracts.test.ts`), and protocol conformance covers lifecycle violations. It is weak at the edges of a run, which is where the confirmed false passes are.

## Missing tests

| Gap                                                         | Finding |
| ----------------------------------------------------------- | ------- |
| `executePlan` with no assertions or an undeclared name      | V3-01   |
| Frames sent after the terminal and after the grace window   | V3-02   |
| Non-zero exit or signal after the terminal                  | V3-11   |
| Redaction of other JSON spellings in invalid frames         | V3-03   |
| `times: { min: 0 }`                                         | V3-04   |
| `callTool` after return must change the verdict             | AUD-02  |
| Handler returns while a tool is still running (works today) | AUD-02  |
| Process-tree cleanup, per platform                          | V3-12   |
| `suiteExitCode` with only skips                             | AUD-03  |
| Any run on Node 22                                          | AUD-04  |
| Type-level test that `.not.<typo>` does not compile         | V3-06   |

Several `core/test/execution.test.ts` cases use an in-memory connection. They test the engine well and say nothing about processes; acceptance tests cover part of that.

## Layers

| Layer                             | Exists today                                            | Add                                                                    |
| --------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1. Deterministic unit             | yes                                                     | the gaps above                                                         |
| 2. Protocol conformance           | yes, TypeScript and one Python agent                    | a fixture set of valid and invalid transcripts any language can replay |
| 3. Adapter integration            | Vercel with the SDK's mock models; fake native runtimes | recorded real provider responses                                       |
| 4. Recorded execution replay      | `executePlan` re-runs the agent; no model replay        | model response record and replay at the model interface                |
| 5. Live model smoke               | none in CI; local Ollama experiment in `docs/audit`     | opt-in job with a spending limit                                       |
| 6. Repeated behavioral evaluation | none                                                    | a report over N runs, outside the pass/fail contract                   |

Layers 1 to 4 test Causign. Layers 5 and 6 measure a model. A green layer 1 says nothing about a model, and one live success says nothing about reliability.

## Repeated evaluations: what a report must hold

Number of runs, the scenario and its expected behavior, counts of `PASS`, `FAIL`, `ERROR` and `INCOMPATIBLE`, the success rate over judged runs (excluding `ERROR`, which is reported separately), a Wilson 95% interval, failure categories with one trace each, provider, exact model id and sampling settings, token and money cost, date, and a statement that hosted models can change under the same name. For scale: 20 of 20 successes still allows a true rate of about 84% at 95% confidence.

## Techniques worth adopting

- Invariant tests over generated event sequences: "no incomplete trace passes a negative claim", "a recorded violation never becomes `PASS`". The state machine is small enough to enumerate without a new dependency.
- Fault injection at the process boundary: late frames, exit codes, partial writes.
- Mutation testing once, as a diagnostic on `core/assertions`, not as a gate.

## Not done

No paid or hosted model calls. No Node 22 run of the suite. No POSIX or macOS run by this audit.
