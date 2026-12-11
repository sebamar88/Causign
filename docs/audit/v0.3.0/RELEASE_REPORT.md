# 0.3.0 release report

2026-12-10. Branch `release/v0.3.0`, from `main` at `2fa2e2f`. Draft pull request
[#18](https://github.com/sebamar88/Causign/pull/18). Not merged, not published,
version still `0.2.2`. Baseline: [BASELINE.md](BASELINE.md). Plan:
[implementation plan](../../designs/2026-12-10-v0.3.0-implementation-plan.md).
Release notes and migration: [release-0.3.0.md](../../release-0.3.0.md).

## Verification

Code at `1725141`.

| Gate                                       | Result                                  |
| ------------------------------------------ | --------------------------------------- |
| `pnpm install --frozen-lockfile`           | pass                                    |
| `check:generated`, lint, typecheck         | pass                                    |
| Prettier, excluding local tool folders     | pass                                    |
| Tests, Windows 11, Node 26.13.1            | 829 passed, 6 skipped                   |
| Tests, Linux (Docker), Node 22             | 828 passed, 7 skipped                   |
| `test:packed` (8 archives, offline)        | pass                                    |
| `pnpm audit`                               | no known vulnerabilities (baseline: 20) |
| `git diff --check`, `git fsck --full`      | clean (dangling objects only)           |
| Report viewer in a real browser (Chromium) | pass after two fixes, see below         |

Skipped tests are platform conditions: POSIX-only signal and process group tests
on Windows, Windows-only ones on Linux, and the Python adapter where
`CAUSIGN_PYTHON` is not set.

### CI

| Commit    | Run                                                                          | Result                                                         |
| --------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `d15ee3a` | [48626073922](https://github.com/sebamar88/Causign/actions/runs/48626073922) | 8 of 8 pass                                                    |
| `d0e5ac5` | [48629615266](https://github.com/sebamar88/Causign/actions/runs/48629615266) | failed: a test fixture exceeded the SDK output buffer on Linux |
| `2241838` | [48630431260](https://github.com/sebamar88/Causign/actions/runs/48630431260) | 8 of 8 pass                                                    |

The eight jobs: Ubuntu x64 (Node 22 and 24.21.0), Ubuntu ARM64, Windows (Node 22
and 24.21.0), macOS ARM64, and the AI SDK floor (`7.0.100` and `~7.0.100`). Runs
for later commits are on the pull request.

### Coverage

Same engine (Vitest 4.1.12), configuration, platform and Node version.

|                  | Lines | Branches | Functions | Statements |
| ---------------- | ----- | -------- | --------- | ---------- |
| `main` `2fa2e2f` | 76.43 | 69.74    | 76.38     | 74.68      |
| This branch      | 75.78 | 68.85    | 76.20     | 74.07      |

The remaining difference is code that acceptance tests run from `dist` in child
processes, which the measurement does not see. The drop reported earlier
compared two coverage engines. No threshold was changed.

## Independent review

Reviewers with separate contexts attacked the branch by running code with
simulated models and synthetic secrets. Each fix has a test that failed first.

### First review

Eleven findings (R-01 to R-03, S-01 to S-08), all fixed. See commit `04289ff`
and the `v030-redaction-review`, `v030-replay` and `v030-provider-failure`
tests.

### Second review: protocol, replay, security, packaging

| ID               | Severity | Finding                                                         | State                                            |
| ---------------- | -------- | --------------------------------------------------------------- | ------------------------------------------------ |
| A-1              | P1       | A replayed provider failure was classified differently          | fixed                                            |
| B-1              | P1       | A second model object made a live call during a replay          | fixed                                            |
| A-2, B-4, D-3    | P2, P3   | Late original-model call, swallowed failure, redaction priority | fixed                                            |
| A-3              | P2       | A declared failure that escaped was `ERROR`, not `FAIL`         | fixed                                            |
| B-2, B-3, B-5    | P2       | Frame limit, error fidelity, recording directory                | fixed                                            |
| B-6              | P3       | Calls are matched by position                                   | accepted: fails safe                             |
| C-1, C-2, C-3    | P2, P3   | Escaped token and related redaction gaps                        | fixed                                            |
| C-4              | P2       | `SIGTERM`/`SIGHUP` left agents running                          | fixed; `SIGKILL` of the runner cannot be handled |
| C-5              | P3       | A reused process id could be signalled                          | accepted: found by reading, not reproduced       |
| C-6              | P3       | A secret learned late is still part of an earlier digest        | documented                                       |
| C-7              | P2       | Publishing a lower stable version moves `latest` back           | fixed                                            |
| C-8              | P2       | Published archives are rebuilt, not the tested ones             | fixed                                            |
| D-1, D-2, D-4..8 | P2, P3   | Viewer labels replays, CLI messages, types and documentation    | fixed                                            |

### Re-review of the replay fixes

The two P1 fixes were reviewed again, and each round of fixes after that.

| ID       | Severity | Finding                                                            | State                                      |
| -------- | -------- | ------------------------------------------------------------------ | ------------------------------------------ |
| V-1, V-2 | P1       | `generateObject` or per-call telemetry in a tool reached the model | fixed                                      |
| V-3      | P2       | The call was reported after it reached the provider                | fixed                                      |
| V-4      | P2       | An application that fetches or exports telemetry gets `ERROR`      | intended and documented: replay is offline |
| V-5      | P2       | Three unusual error shapes replayed differently                    | fixed                                      |
| V-6      | P3       | Diagnostic said the run went on when it did not                    | fixed                                      |
| V-7      | P1       | A `fetch` taken before the replay reached the provider             | fixed                                      |
| V-8      | P1       | A library replacing the dispatcher lifted the block                | fixed: sockets are refused instead         |
| V-9      | P2       | The block broke `compose` on the dispatcher                        | fixed                                      |

The last round, at `1725141`, reproduced no further finding inside the
documented limits. It ran on Node 26.13.1; Node 22 is covered by the test suite.

## Report viewer

Checked in Chromium with artifacts from the packed CLI installed in an empty
project: `PASS`, `FAIL`, `ERROR`, `INCOMPATIBLE`, `SKIP`, a late request, a
recorded and a replayed run, artifacts written by `0.2.2`, a truncated artifact,
and a 390 px viewport. Replayed runs are labelled and show no duration. Found and
fixed (`2241838`): diagnostics were listed twice, and a report that failed to load
kept the previous scenario count. The only console error is a missing favicon.

## Windows processes

A child of a Node agent ends with it. A `detached` child, or a child of a non-Node
process, can survive, and the run can pass without a diagnostic if it holds no
output pipe. A strict mode would only catch pipe holders, so none was added. The
cases are tabled in [results and security](../../results-and-security.md).

## Provider validation

| Provider                | Tested live                  | With mocks                 | Status                                                |
| ----------------------- | ---------------------------- | -------------------------- | ----------------------------------------------------- |
| Harness `mock` provider | no                           | yes, in CI (5 cases)       | tool calls, stream, structured output, replay agree   |
| Ollama `qwen3.5:9b`     | yes, before the replay fixes | not applicable             | tool calls and replay agree; structured output `FAIL` |
| Ollama `mimo-v2.6`      | yes, before the replay fixes | not applicable             | same                                                  |
| OpenAI                  | no                           | no provider-specific mocks | **unverified**                                        |
| Anthropic               | no                           | no provider-specific mocks | **unverified**                                        |
| Gemini                  | no                           | no provider-specific mocks | **unverified**                                        |

No paid call was made. Harness: `scripts/provider-validation`. Evidence:
[evidence](evidence).

## Compatibility

Run on Windows against the published `0.2.2` packages: new runner with old
adapter works, and new features return `INCOMPATIBLE`; old runner with new
adapter works. New artifacts need a 0.3.0 reader. The table and the breaking
changes are in the [release notes](../../release-0.3.0.md).

## Release governance

- Merging publishes nothing. Publication is a manual dispatch from `main` naming
  the commit and version, with a dry run by default
  ([publishing](../../npm-publishing.md)).
- C-7 resolved: SemVer-ordered tags that never move back; a published version is
  skipped only when its content is identical.
- C-8 resolved: one `pack` job; every acceptance runner and the publish job use
  those archives, verified against a SHA-256 manifest.
- Evidence: `scripts/publish-packages.test.mjs`,
  `scripts/publish-workflow.test.mjs`, local dry runs against the public registry
  (read only) and packed acceptance over the packed archives. The publish
  workflow itself has not run on GitHub: it can only be dispatched from `main`.
- Open, for the owner: add a required reviewer to the `prd` environment.

## Remaining limitations

- A replay does not cover child processes, worker threads, UDP, native add-ons
  or connections opened before it started.
- A call that disables the AI SDK telemetry is not detected while recording.
- Without `expectedProviderFailures`, a failure the agent swallows does not
  change the verdict; it appears as `model-call-failed`.
- Windows can leave an agent's child processes running.
- Redaction is best effort and `inheritEnv` is not a sandbox.
- Effects that bypass `callTool` stay invisible.
- Not rerun after the last replay changes: live Ollama.

## Decisions

| Decision             | Verdict   | Why                                                                 |
| -------------------- | --------- | ------------------------------------------------------------------- |
| Merge                | **NO-GO** | needs the owner's review and a green CI on the final commit         |
| Release `0.3.0-rc.1` | **NO-GO** | needs the merge and an authorized version change                    |
| Public `0.3.0`       | **NO-GO** | no hosted provider validation; no feedback from a release candidate |
| Production readiness | **NO-GO** | developer preview: not a sandbox, redaction is best effort          |

## Roadmap to 0.4.0

| Goal                           | What 0.3.0 already gives                       | Open decision                          |
| ------------------------------ | ---------------------------------------------- | -------------------------------------- |
| Baseline against candidate     | build, scenario, configuration, model identity | a comparison report format             |
| Repeated runs and statistics   | per-run results, recordings                    | what a flaky verdict means             |
| Dynamic mocks, fault injection | declared mocks, expected provider failures     | declarative or code                    |
| Multi-agent and distributed    | correlation ids per run                        | identity and causality across runs     |
| Python SDK                     | `causign/1` and JSON schemas                   | conformance suite as the contract      |
| Non-textual communication      | traces are JSON events                         | representation type, integrity, origin |

First: hosted provider validation, Windows process cleanup, V3-14.
