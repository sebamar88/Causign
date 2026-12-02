# P0 remediation

Positioning: **Causign — Behavioral Contract Testing for AI Agents. Verify what agents do, not just what they say.**

Status: the five P0 fixes are implemented in the working tree on top of `230e249`. **Nothing is committed, pushed, published or version-bumped.** The license is still missing and awaits an owner decision.

## Step 1: validation

Reproduced against a local build of `main`, linked into temporary consumers, and against published `0.1.1`.

| Finding | Development build before the fix                                                       | Published `0.1.1` | Notes                                                                                                                                                                                                            |
| ------- | -------------------------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-01  | Canary in `inspect` output and `plan-1.json`                                           | Same              |                                                                                                                                                                                                                  |
| SEC-02  | Synthetic `causign-planted-probe.exe` ran through `openProcess` and `runNativeProcess` | Same              | `NoDefaultCurrentDirectoryInExePath` removed in the probe. A first probe printed nothing because of a quoting error in the probe itself                                                                          |
| EC-01   | R01 `PASS`, one real effect                                                            | Same              |                                                                                                                                                                                                                  |
| EC-13   | R12, R13                                                                               | Same              | **Wider than audited:** `void` tools, large results, empty error messages and non-JSON throws also failed. A tool input with `undefined` or a `Date` threw before `tool.requested`, so intent was never recorded |
| EC-16   | V9, V10 `PASS`, zero tool events                                                       | Same              |                                                                                                                                                                                                                  |

## Dependency order used

SEC-01 → SEC-02 (independent) → EC-13 (recording must not depend on strict JSON) → EC-01 (protocol change) → EC-16 (needs EC-01's lifecycle rule).

## Where the audit's proposals were changed

| Audit proposal                                                | Decision                                                                                                    | Reason                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Fail closed regardless of mock count                          | `reject` by default only when mocks are declared; mock-free scenarios opt in with `unmockedTools: "reject"` | The P0 is incorrectly configured mocks. **Limit:** mock-free scenarios stay open           |
| Unused mock fails the scenario                                | Diagnostic only                                                                                             | Defensive mocks are legitimate; a mistyped mock is caught because the real call is blocked |
| Unserializable values make the run `ERROR`                    | Explicit `causign.unrecorded` marker; never throw into the agent                                            | Ending the run changes behavior; no assertion reads tool output                            |
| Until EC-16 is fixed, stop advertising `observe.toolRequests` | Fixed instead; the claim is withheld only from the `0.1.1` Vercel adapter                                   |                                                                                            |

## Test-first evidence

Each batch was run and seen failing before its fix.

| Batch                   | File(s)                                                                               | Before fix                                      | Controls passing before fix |
| ----------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------- |
| Original P0s            | `tests/acceptance/p0-{secrets,executables,tool-values,mocks,vercel-requests}.test.ts` | 46 failed                                       | 6                           |
| Security review 1       | `p0-review-security.test.ts`                                                          | 12 failed                                       | 0                           |
| Behavior review 1       | `p0-review-behavior.test.ts`                                                          | 10 failed                                       | 0                           |
| Security review 2       | `p0-review-redaction.test.ts`                                                         | 4 failed                                        | 0                           |
| Behavior review 2       | `p0-review-recording.test.ts`                                                         | 11 failed, then 1 more after fixing its fixture | 0                           |
| Behavior review 3 and 4 | same file                                                                             | 4 failed, then 1 failed                         | 0                           |

Several of my own tests were wrong on first writing and were corrected before or while going red: a vacuous stderr boundary case, three transformed-secret cases that never reached the recorded channel, a wrong fixture mode, an invalid capability combination, a broken schema walker, and a revoked-proxy case that revoked too late. `packages/core/test/redact.test.ts` and `packages/protocol/test/intercept-all.test.ts` were written **after** their implementation and are boundary tests, not red-first evidence. The `metadata` sampling in the schema walk was added last and checked by mutation: it fails when `metadata` redaction is removed.

## Pre-existing tests whose expectations changed

| Test                                                | Change                                                                                | Why                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `cli/test/report/open-browser.test.ts`              | Windows expects the System32 path                                                     | The bare name was the vulnerability                                    |
| `core/test/execution.test.ts` (4 definitions)       | Added `unmockedTools: "allow"`; assertions unchanged                                  | They test selective interception with adapters lacking `intercept.all` |
| `adapter-vercel/test/tools.test.ts`                 | Non-JSON results now pass through instead of throwing                                 | The old expectation was EC-13                                          |
| `sdk/test/bridge.test.ts`, accessor guard           | Still never executes the getter; the tool now runs and the input is marked unrecorded | EC-13                                                                  |
| `sdk/test/bridge.test.ts`, selected local rejection | `run.errored` (`unobservable`) instead of `run.failed`; still no invented decision    | A lost request must not leave assertions decided                       |
| `adapter-vercel/test/fixtures.ts`                   | Harness implements the two new context methods                                        | Interface addition                                                     |

No lifecycle rule was removed. One rule is relaxed **only** for adapters advertising `intercept.all`: a selected request may be declared `intercepted: false`, after which only a non-runner rejection is accepted.

## Independent review

Two fresh reviewer subagents without the author's context: one for security, one for behavior. Both read and executed the code, wrote probes outside the repository and made no repository changes. (Codex was not used: its sandbox could not read files during the audit.)

| Round             | SEC-01                  | SEC-02                  | EC-01                   | EC-13                   | EC-16                   |
| ----------------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- |
| 1                 | **Reject**              | Accept with limitations | Accept with limitations | Accept with limitations | **Reject**              |
| 2                 | **Reject**              | Accept with limitations | Accept with limitations | Accept with limitations | **Reject**              |
| 3                 | Accept with limitations | Accept with limitations | Accept with limitations | Accept with limitations | Accept with limitations |
| 4 (behavior only) |                         |                         | Accept with limitations | Accept with limitations | Accept with limitations |

Defects the reviewers found that the author's tests missed included: `executePlan` leaking; ordinary env values corrupting artifacts (**a regression introduced by the first fix**); `tool.mock` values unredacted (**a regression introduced by the second fix**); rejection recording inside an AI SDK callback that swallows errors; duplicate call ids erasing a forbidden request; and deeply nested model input erasing a request.

**Awaiting independent review** (made after the last review round):

1. The rejection-handler part of the lost-request rule in `sdk/src/bridge.ts` (reviewer-proposed in round 4), with its test and the changed selected-rejection expectation.
2. The `metadata` sampling in the redaction schema walk (test only, reviewer-proposed).

## Final verification

Windows 11, Node 26.13.1, pnpm 11.25.0.

| Command                                                                                   | Result                                                                                                   |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint`, `check:generated`, `typecheck`, `build`                      | Pass                                                                                                     |
| `pnpm test` (unit, integration, protocol conformance, cross-language Python, adversarial) | 49 files; **570 passed, 1 skipped** (pre-existing skip)                                                  |
| `pnpm test:coverage`                                                                      | Pass; 83.59% lines (85.2% before). New code exercised through child processes and `dist/` is not counted |
| `pnpm test:packed`                                                                        | Pass: 8 archives installed offline, seven scenarios, plugin, report viewer                               |
| Linux, macOS, ARM; GitHub CI                                                              | **Not run.** Nothing was pushed. Windows-only SEC-02 tests are skipped on other platforms                |

Original audit reproductions on the final build:

| Case                                       | Before                           | After                                                                                                                                  |
| ------------------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| R01 mistyped mock                          | `PASS`, 1 real effect            | `ERROR`, **0** real effects (`ERROR` because the agent did not catch the block, so its output assertion is `NOT_EVALUATED`; see EC-07) |
| R12, R13                                   | `FAIL` after a successful effect | `PASS`                                                                                                                                 |
| V9, V10                                    | `PASS`, 0 tool events            | `FAIL`, request and rejection recorded                                                                                                 |
| SEC-02 planted probe through `openProcess` | Ran                              | `ENOENT`; plain Node `spawn` in the same probe still runs it, so the probe is still effective                                          |
| SEC-01 CLI canary                          | In output and plan               | 0 hits in `inspect`, `run` output and all 3 artifacts                                                                                  |

Unchanged by design, because they are other findings: R02–R09, R10, R11, R15, R16, R18, R19, R22, V2, V3, V6, V8 and the `ops bad` ordering case. R14 still leaks a secret **inherited from the parent environment** (SEC-03).

## Remaining limitations

**SEC-01**

- Inherited parent environment variables are not redacted (SEC-03).
- Not redacted: values under the length thresholds; base64, URL-encoded, hashed or split copies; individual PEM lines; `agent.command`, `agent.cwd`, evaluator `provider` and `model` in config; tool names and identifiers; your own scenario text beyond the data fields.
- A custom `ProcessConnection`, or a wrapper such as `{...connection}`, must forward the non-enumerable `secrets` property, or `executePlan` redacts only what the plan itself reveals.

**SEC-02**

- Absolute `PATH` entries inside a project stay trusted. DLL planting is not addressed.
- Not exercised: planted `taskkill`, `wsl`, `rundll32`; a real browser launch with the full `url.dll` path (**needs a manual smoke test**); UNC paths; app execution aliases.

**EC-01**

- Mock-free scenarios run real tools unless `unmockedTools: "reject"`.
- Only `execute` is controlled: AI SDK `onInput*` hooks and schema validators still run.
- Unknown-tool, invalid-argument and agent-policy declines do not fail a scenario by themselves; nothing executed.
- No per-tool allowlist: `allow` opens every unmocked tool.
- Cooperative: uninstrumented effects and dishonest adapters are out of reach.

**EC-13**

- `toJSON` and the getters it reads run during recording and can mutate the live value.
- JSON projection is lossy (`Map`, `Set`, `NaN`). Final output and approval inputs stay strict JSON.
- Deeply nested **mock response** values are untested: the reviewer's harness overflowed without producing a result (no `PASS` observed).

**EC-16**

- **Silent false `PASS` remains in two mixed-version setups:** runner, SDK and adapter all `0.1.1`; and the `0.1.1` Vercel adapter with a new SDK when its bridge options are renamed or omit `name` (a new runner still reports `INCOMPATIBLE` only if the adapter name is `causign-vercel`). These are unsupported.
- Custom non-Vercel adapters are trusted to report declined requests.
- Calls made after the handler returns are still invisible (EC-18).

## Breaking changes to announce

1. Scenarios with mocks now block unmocked tools.
2. Adapters without `intercept.all` are `INCOMPATIBLE` for mocked scenarios.
3. Plans and inspection hold `[redacted]` for env values; `openProcess(plan.agent)` throws.
4. `executePlan` refuses mocked plans without `unmockedTools`.
5. On Windows, bare commands no longer resolve from the working directory or relative `PATH` entries.
6. `callTool` and the Vercel wrapper no longer reject non-JSON tool values.
7. `AgentContext` gains `declineTool` and `unobservable` (affects custom implementations).
8. The new SDK and runner refuse request evidence from the `0.1.1` Vercel adapter.
9. Tool error messages over 4096 characters are replaced by a note.
10. A caught, unrecordable request ends the run as `ERROR`.

**Release requirement:** release all packages together under a new minor version. Do not change a `package.json` version on `main` until you intend to publish: that push triggers publication (SEC-05).

## Release requirement still open: license (DX-01)

No license file or manifest field exists. No license has been chosen; that needs the owner's approval.
