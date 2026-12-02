# Security and trust boundaries

## What Causign actually guarantees

| Property                                                        | Provided?                                                                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Observation of calls the adapter chooses to report              | Yes, with lifecycle consistency checks                                                          |
| Mocking of instrumented calls whose name exactly matches a mock | Yes. The mocked implementation is not invoked                                                   |
| Blocking of other tool calls                                    | **No.** Unmatched calls run (EC-01)                                                             |
| Runner-initiated rejection                                      | **No.** `tool.reject` exists in the protocol; `core/src/execute.ts` only ever sends `tool.mock` |
| Process isolation                                               | Separate process only. Same user, filesystem, network and environment                           |
| Sandbox                                                         | **No**                                                                                          |
| Evidence integrity                                              | **No.** Plain JSON, no signature or hash chain; timestamps and events come from the adapter     |
| Protection against a malicious or buggy adapter                 | **No**                                                                                          |

`docs/results-and-security.md` states most of these limits honestly. The README headline does not (SEC-04).

Field convention: where a finding has no separate Description line, its title and Evidence carry it; Dependencies are none unless stated.

Secondary packages (report server, discovery, runtime, native adapters, publishing) were reviewed by a delegated reviewer. Each finding below says who verified it.

---

## SEC-01: `agent.env` values are written to artifacts and printed

> **Remediated in the working tree (unreleased).** Fixed for values set in `agent.env`. Tests: `p0-secrets.test.ts`, `p0-review-security.test.ts`, `p0-review-redaction.test.ts`, `core/test/redact.test.ts`. CLI canary rerun: 0 hits. Review: accept with limitations. Rotate any key already shared through `0.1.x` artifacts; the fix does not clean old files. Details and limitations: [remediation record](REMEDIATION.md). The text below describes `0.1.1`.

- **Severity:** P0. **Confidence:** High. **Effort:** 1 d. **Verified:** reproduced by auditor.
- **Component:** `core/src/compile.ts:123` (copies the agent reference into the plan), `cli/src/reporters/json.ts:59`, `cli/src/inspect.ts:12`.
- **Repro:** In config set `env: { OPENAI_API_KEY: process.env.FAKE_KEY }`, `FAKE_KEY=sk-FAKE-canary-987`. Run `causign inspect`, then `causign run`, then `grep -r sk-FAKE-canary-987 .causign`.
- **Observed:** The canary appears in `inspect` stdout and in `plan-1.json`.
- **Impact:** `docs/getting-started.md` presents `env` as the way to supply values, and `docs/ci.md` tells users to upload `.causign/results` with `if: always()`. A real key set this way reaches CI logs and downloadable artifacts. The warning "do not commit secrets" does not cover this path.
- **Solution:** Store only env variable **names** in plans and inspect output. Apply the same to `RunPlan` passed to `onPlan`.
- **Acceptance:** The canary appears nowhere under `.causign` or on stdout. A regression test enforces it. Release notes tell `0.1.x` users to rotate any key passed via `env` whose artifacts were shared.

## SEC-02: Windows can execute binaries planted in a project directory

> **Remediated in the working tree (unreleased).** Fixed. Tests: `p0-executables.test.ts`, `p0-review-security.test.ts` (Windows only). Planted probe rerun: `ENOENT`. Review: accept with limitations. A real browser launch needs a manual smoke test. Details and limitations: [remediation record](REMEDIATION.md). The text below describes `0.1.1`.

- **Severity:** P0. **Confidence:** High for the lookup behavior, Medium for exposure frequency. **Effort:** 1 d.
- **Component:** `runtime/src/process.ts:23`, `runtime/src/target.ts:15`, `cli/src/report/open-browser.ts:9`, `taskkill.exe` in `runtime/src/process.ts` and `core/src/transport/process.ts:116`, `wsl.exe` in `target.ts`; by code only, `core/src/transport/process.ts:55` also spawns a bare `agent.command` with `cwd: agent.cwd` (include it in the fix and test).
- **Description:** Bare executable names are spawned. On Windows the lookup includes the working directory before `PATH` unless `NoDefaultCurrentDirectoryInExePath` is set.
- **Repro:** Copy `node.exe` to an empty directory as `claude.exe`. Spawn `claude` with `cwd` set to it, `shell: false`, from a parent without that variable.
- **Observed (auditor):** The planted `claude.exe` ran. The delegated reviewer also ran planted `claude.exe` through `runNativeProcess` and planted `rundll32.exe` through `openBrowser`, and showed a planted `codex.exe` changing probe results. `taskkill.exe` and `wsl.exe` were not reproduced.
- **Note:** On the audit machine the variable was unset at User and Machine scope; only the agent tool shell set it, which masks the issue in that shell.
- **Impact:** Probing an untrusted repository, or running `causign report` inside it, can run its executable with your whole environment.
- **Solution:** Resolve to absolute paths from `PATH`, skipping relative and cwd entries; use `%SystemRoot%\System32\...` for system tools.
- **Acceptance:** A Windows CI test with planted binaries and the variable unset runs none of them.

## SEC-03: Full environment inheritance and no redaction

- **Severity:** P1. **Confidence:** High. **Effort:** 3–4 d.
- **Component:** `core/src/transport/process.ts:58`, `runtime/src/process.ts`, `core/src/trace.ts`.
- **Evidence:** R14: the agent read a parent-process secret; it appeared verbatim in the trace, the result, and the stderr diagnostic printed by the run.
- **Impact:** Every CI secret reaches every adapter. Tool arguments, outputs, model messages and stderr (up to 64 KiB) are persisted in clear text.
- **Solution:** (1) Opt-in `inheritEnv` allowlist with a compatible default for now. (2) Redaction hook plus default masking of values of env variables whose names match `KEY|TOKEN|SECRET|PASSWORD`. (3) Say plainly that redaction is best effort.
- **Acceptance:** R14 artifacts do not contain the canary with default redaction.

**Update (validation sprint): partly fixed in the working tree.** Inherited values with credential-looking names, and connection URLs with a password, are now redacted from output and artifacts (`environmentSecrets`, `tests/acceptance/p0-inherited-secrets.test.ts`). Not done: the `inheritEnv` allowlist, so every adapter still receives the whole parent environment. Limits: [results and security](../results-and-security.md).

## SEC-04: Product claims exceed enforceable guarantees

- **Severity:** P1. **Confidence:** High. **Effort:** 1 d.
- **Component:** `README.md`, banner ("security evidence for AI agents").
- **Claims and reality:**
  - "Verify what it executes": verifies what the adapter reports. R08: a direct side effect with `not.toHaveBeenExecuted` is `PASS`. A raw adapter that declares tool observation and emits nothing also passes (`proto-run.mjs`, `silent`).
  - "Interception that fails closed": true for a **selected** call awaiting a decision (code and unit tests). Selection itself fails open (EC-01).
  - "Security evidence": evidence is unsigned self-report.
- **Impact:** A user may treat a green run as proof that a payment cannot happen.
- **Solution:** Call it behavioral testing of instrumented tool calls. Add one sentence under the headline: only calls routed through the adapter are observed.
- **Acceptance:** No security or verification claim without that qualifier.
- **Not fixable by wording:** R08 is inherent to cooperative instrumentation. Do not try to solve it with a sandbox.

## SEC-05: Publishing pipeline trusts mutable inputs with a long-lived token

- **Severity:** P1. **Confidence:** High for configuration; exploitation not attempted. **Effort:** 2 d. **Verified:** workflow read by auditor.
- **Component:** `.github/workflows/publish.yml`, `scripts/publish-packages.mjs`.
- **Description:** Actions pinned by tag; `NPM_TOKEN` instead of OIDC trusted publishing; no `--provenance` or protected environment; install and tests share the publishing job; any manifest push to `main` publishes; publication does not require the four-platform matrix. Reviewer observed the planner would accept a prerelease-style version and tag it `latest` (stubbed registry).
- **Impact:** A compromised action or dependency could publish a malicious package as latest.
- **Solution:** Pin actions by SHA, build in a tokenless job, publish from a protected environment with OIDC and provenance, require CI.
- **Acceptance:** No long-lived npm token; provenance visible on npm.

## SEC-06: Dependency advisories

- **Severity:** P2. **Confidence:** High that advisories are reported; exploitability not assessed. **Effort:** 1 d.
- **Evidence:** `npm audit` in the clean consumer: 10 advisories (9 moderate, 1 high: `picomatch@4.0.3`), also naming `ajv@8.17.1` and `yaml`. `pnpm audit --prod` in the workspace: 17 (6 high, 9 moderate, 2 low); the visible entries include `fast-uri` via `ajv`.
- **Impact:** Fails common CI audit gates at adoption. Causign pins exact versions, so consumers cannot receive patches without overrides.
- **Solution:** Upgrade; use ranges for non-peer runtime dependencies; add scheduled audit.
- **Acceptance:** Clean consumer `npm audit` has no high findings.

## SEC-07: Terminal escape injection in `discover`

- **Severity:** P2. **Confidence:** High. **Effort:** 0.5 d. **Verified:** delegated reviewer reproduced; not rerun.
- **Component:** `cli/src/agent-discovery.ts`.
- **Impact:** An untrusted definition can clear the terminal or forge output lines.
- **Evidence:** A YAML agent name containing `\x1b` sequences was printed raw.
- **Solution / acceptance:** Strip control characters in text mode; test it.

## SEC-08: Claude output profile may load project memory

- **Severity:** P2. **Confidence:** Low to Medium, **not reproduced** (needs a model run). **Effort:** 0.5–1 d.
- **Component:** `adapter-claude-code/src/launch.ts`.
- **Description:** By the reviewer's reading of local `claude --help`, the flags passed do not clearly disable `CLAUDE.md` loading. Tool denial rests on CLI flags; the translator does not verify that no tool ran.
- **Impact:** Local context could silently change a test verdict.
- **Solution / acceptance:** Canary test proving project memory does not change output, or document it.

## Checked and found sound

Report server (delegated reviewer, scripted): token required (401), wrong `Host` rejected (403), bad `Origin` (403), POST (405), two traversal paths (404). By code: loopback bind, random 256-bit token, constant-time comparison, strict CSP, no CORS, fixed asset list, bounded responses; untrusted data rendered with `textContent`. Artifact file names derive from indexes, not scenario IDs. Spawns use `shell: false`. Plugins load only from an explicit manifest. The Codex adapter never executes. Frame, trace, message and stderr limits exist in core.

## Not assessed

POSIX and WSL process-tree cleanup, descendant processes surviving a test, filesystem race attacks on the report viewer, browser UI behavior, adversarial memory exhaustion beyond existing unit tests, and prompt injection against a real model. A prompt-injected agent is covered only to the extent its resulting tool calls are instrumented and asserted.
