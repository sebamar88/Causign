# 0.3.0 release report

2026-12-10. Branch `release/v0.3.0`, from `main` at `2fa2e2f`. Not pushed, not
published, version still `0.2.2`. Baseline: [BASELINE.md](BASELINE.md). Plan:
[implementation plan](../../designs/2026-12-10-v0.3.0-implementation-plan.md).
Release notes and migration: [release-0.3.0.md](../../release-0.3.0.md).

## Verification

Code at `04289ff`.

| Gate                                  | Result                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`      | pass                                                                         |
| `check:generated`, lint, typecheck    | pass                                                                         |
| Prettier, excluding local `.claude/`  | pass                                                                         |
| Tests, Windows 11, Node 26.13.1       | 768 passed, 4 skipped                                                        |
| Tests, Linux (Docker), Node 22        | 765 passed, 7 skipped                                                        |
| `test:packed` (8 archives, offline)   | pass                                                                         |
| `pnpm audit`                          | no known vulnerabilities (baseline: 20)                                      |
| `git diff --check`, `git fsck --full` | clean (dangling objects only)                                                |
| Documentation examples with imports   | type-check, except one fragment and one that imports the reader's own module |
| CI (macOS, ARM64, Node 24)            | **not run**: the branch is not pushed                                        |

Coverage with Vitest 4: lines 74.37, branches 67.46, functions 73.51. The
baseline (lines 80.27) was measured with Vitest 3.2.4 and is not comparable.
Measured with Vitest 3.2.4 on this branch before the last changes, lines were
77.93: **a real drop of about 2.3 points**. Code that runs in child processes is
not measured. No coverage threshold was changed.

## Independent review

Two reviewers with separate contexts attacked the branch by running code with
simulated models and synthetic secrets. All reproduced findings were fixed,
each with a failing test first. **The fixes were not reviewed again by an
independent reviewer.**

| ID   | Severity | Finding                                                                | Resolution                                     | Test                    |
| ---- | -------- | ---------------------------------------------------------------------- | ---------------------------------------------- | ----------------------- |
| R-01 | P1       | A declared provider failure hid an undeclared one and passed           | every failed call must be declared             | `v030-provider-failure` |
| R-02 | P1       | A stream that failed midway replayed as the error alone and could pass | not replayable                                 | `v030-replay`           |
| R-03 | P2       | A replay reached the provider through the original model object        | the call ends the run                          | `v030-replay`           |
| S-01 | P2       | Redaction rules skipped when the agent failed before the handshake     | applied there too                              | `v030-redaction-review` |
| S-02 | P2       | Model names in results were not redacted                               | redacted                                       | `v030-redaction-review` |
| S-03 | P2       | A value learned in one scenario stayed in the artifacts of others      | applied across the suite                       | `v030-redaction-review` |
| S-04 | P3       | A request digest lets a short secret in a prompt be guessed            | removed from traces; documented for recordings | `v030-replay`           |
| S-05 | P3       | A rule could rewrite fingerprints in plans only                        | own digests are left alone                     | `v030-redaction-review` |
| S-06 | P3       | Rules did not learn from agent arguments                               | learned                                        | `v030-redaction-review` |
| S-07 | P3       | An empty prefix passed through `RunOptions` exhausted memory           | rules are validated                            | `v030-redaction-review` |
| S-08 | P3       | Escaped spellings on stderr were not matched                           | decoded                                        | `v030-redaction-review` |

## Finding status

| Finding | State                                                                                           |
| ------- | ----------------------------------------------------------------------------------------------- |
| AUD-03  | fixed; breaking exit code                                                                       |
| AUD-06  | `inheritEnv` and `config.redaction`; best effort, opt-in                                        |
| AUD-07  | fixed                                                                                           |
| AUD-08  | `expectedProviderFailures`                                                                      |
| AUD-05  | open: local Ollama only                                                                         |
| V3-06   | fixed                                                                                           |
| V3-12   | fixed on POSIX; **open on Windows**                                                             |
| V3-13   | messages, `--version`, discovery guide, adapter example fixed; per-command help and others open |
| V3-14   | open                                                                                            |
| V3-10   | open: owner actions (branch protection, advisory)                                               |

Found here and also fixed: the late-request report could be dropped when the
output buffer was full; object keys that collided after redaction overwrote
each other; a prerelease would have been published under the `latest` tag.

## Model record and replay

Verified with simulated providers: generate and stream with tool calls,
changed request, extra call, unused response, redacted response, recorded
outage, tampered file, adapter without the capability. The provider call count
during replay is checked from a file the fake provider writes.

## Provider validation

| Provider                  | Evidence | Result                                                              |
| ------------------------- | -------- | ------------------------------------------------------------------- |
| Simulated (AI SDK mocks)  | test     | covered above                                                       |
| Ollama `qwen3.5:9b`       | real     | tool calls and replay agree; structured output `FAIL`; no streaming |
| Ollama `mimo-v2.6`        | real     | same                                                                |
| Provider unreachable      | real     | `ERROR provider-unavailable`                                        |
| OpenAI, Anthropic, Gemini | none     | **pending**: needs credentials and authorization to spend           |

The structured output failure is the example Ollama model ignoring the response
format. Evidence: [evidence](evidence). Harness: `scripts/provider-validation`.

## Security and privacy

- Redaction and `inheritEnv` reduce exposure; neither is a guarantee, and
  `inheritEnv` is not a sandbox. Limits are in
  [results and security](../../results-and-security.md).
- Recordings hold model responses and request digests. Treat them as sensitive.
- Only calls through the instrumented model are replayed. Another model object,
  tools and evaluators can still reach the network.
- The recording digest detects accidental changes. It is not a signature.

## Compatibility

Run on Windows against the published `0.2.2` packages: new runner with old
adapter works, and new features return `INCOMPATIBLE`; old runner with new
adapter works. New artifacts need a 0.3.0 reader. The table is in the release
notes.

Breaking: all-skipped exit code, required `requestToolApproval` on
`AgentContext`, `.not` typos no longer compile, POSIX process group, late
requests are `ERROR`, an empty `times` bound is rejected.

## Remaining limitations

- Without `expectedProviderFailures`, a failure the agent swallows is not
  reported when a later or concurrent model call succeeds. This predates 0.3.0.
- `executePlan` copies the identity metadata of the plan it is given.
- `onPlan` and `onTrace` see artifacts before later scenarios reveal secrets;
  embedders must call `redactArtifacts`.
- Windows can leave an agent's child processes running.
- Effects that bypass `callTool` stay invisible.

## Decisions

| Decision          | Verdict   | Why                                                                                    |
| ----------------- | --------- | -------------------------------------------------------------------------------------- |
| Pull request      | **GO**    | local gates pass                                                                       |
| Merge             | **NO-GO** | CI has not run on this branch and nobody has reviewed it                               |
| Release candidate | **NO-GO** | needs the merge conditions and an authorized version change; `0.3.0-rc.1` is advisable |
| Public release    | **NO-GO** | no hosted provider validation; review fixes not re-reviewed                            |
| Production        | **NO-GO** | developer preview: not a sandbox, redaction is best effort                             |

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
