# Developer experience

Field convention: where a finding has no separate Description line, its title and Evidence carry it; Dependencies are none unless stated; component is the package named in the evidence.

Isolated consumers outside the workspace, published packages, Windows 11, Node 26.13.1, npm 11.20.0, pnpm 11.25.0.

## Can a developer integrate Causign without understanding its internals?

**Only for a small custom JavaScript agent.** Writing a handler for `serveAgent` and wrapping tools with `context.callTool` is easy and the first scenario is short. For an existing application the developer must:

1. Move the agent into a dedicated process that speaks JSONL on stdout, and stop **all** stdout logging (DX-04).
2. Route every tool through `callTool`, keeping return values strictly JSON (EC-13).
3. Work out how to launch TypeScript (DX-07).
4. With Vercel: pin `ai` to an older release and let Causign construct the agent (DX-02, DX-03).
5. When any of this fails, debug without the child's error message (DX-05).

## Results

| Check                                         | Result                                                                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `npm install` of CLI and SDK, `init`, `run`   | Pass, exit 0, about 17 MB `node_modules`                                                                                     |
| `pnpm add -D`                                 | **Command fails** with `ERR_PNPM_IGNORED_BUILDS` (esbuild). `init` and `run` worked afterwards. Documented workaround exists |
| Upgrade `0.1.0` to `0.1.1`, same starter      | Pass. Only the starter was tested                                                                                            |
| TypeScript scenario and config types          | `tsc` clean in an ESM project                                                                                                |
| TypeScript agent via `node --import tsx`, npm | Works, only because npm hoists Causign's `tsx`                                                                               |
| Same under pnpm                               | **Fails**                                                                                                                    |
| Wrong expected value                          | Clear: expected and observed values plus evidence ID. This is good                                                           |
| `tsconfig` path alias in a scenario           | Fails: `Cannot find package '@app/app.js'`                                                                                   |
| Misspelled scenario key                       | `scenario contract violation at /: must NOT have additional properties`, key not named                                       |
| Environment and authentication                | No `.env` loading. Parent environment is inherited; the `env` field leaks (SEC-01)                                           |
| CI                                            | Exit codes are usable. No JUnit or stdout JSON                                                                               |

Not tested: Linux or macOS consumers, yarn, bun, monorepo consumers, Node 22 locally.

---

## DX-01: No license

- **Severity:** P1. **Confidence:** High for repository and manifests. **Effort:** 0.25 d plus owner decision.
- **Evidence:** No `LICENSE` file, no `license` field in any `package.json`; `npm view @causign/cli license repository.url` printed nothing; the tarball has no license. No `CHANGELOG`, `SECURITY.md` or `CONTRIBUTING.md`.
- **Impact:** Without a license, others have no permission to use or modify the code. This alone stops most organizations.
- **Solution:** Pick a license, add file and fields, add `repository`.
- **Acceptance:** `npm view` shows license and repository for all eight packages.

## DX-02: Vercel adapter cannot install beside current `ai`

- **Severity:** P1. **Confidence:** High. **Effort:** 2–3 d.
- **Component:** `packages/adapter-vercel/package.json:21` (`"ai": "7.0.127"` exact peer).
- **Repro:** `npm install @causign/adapter-vercel@0.1.1 ai@latest` (`7.0.186` at audit time): `ERESOLVE`.
- **Impact:** An existing Vercel AI SDK project must downgrade, so the priority integration is closed to most of its audience.
- **Solution:** Tested range (`>=7.0.127 <8`), CI matrix against floor and latest.
- **Acceptance:** Clean install beside latest 7.x; adapter tests pass on both ends.

## DX-03: Vercel adapter tests a reconstruction of the agent

- **Severity:** P1. **Confidence:** High. **Effort:** 4–6 d.
- **Component:** `adapter-vercel/src/index.ts:30`, `:93`, `:111`.
- **Description:** Options are `model`, `tools`, `instructions`, `maxSteps`. The adapter builds its own `ToolLoopAgent` with `maxRetries: 0`. No temperature or other call settings, provider options, structured output, `prepareStep`, streaming, or existing agent instance. Output is always `{ text }`. Input is a prompt or text-only messages. Tools with `needsApproval`, provider tools and streaming tools are rejected.
- **Impact:** What is tested differs from what ships. Passing tests say little about the production agent. This is the largest adoption blocker for real agents.
- **Solution:** Export instrumentation primitives that wrap the application's own objects: `wrapTools(tools, context)` and `observeModel(model, context)` already exist internally (`events.ts`, `tools.ts`). The application keeps its own `generateText`, `streamText` or agent call inside a `serveAgent` handler. Keep `createVercelAdapter` as the quickstart.
- **Acceptance:** An agent using `temperature`, structured output and `streamText` is tested without being rewritten, and returns its own output shape.

## DX-04: Any `console.log` in the agent breaks the run

- **Severity:** P1. **Confidence:** High. **Effort:** 1 d.
- **Repro:** R10: `ERROR`, `Frame is not JSON`, `Invalid adapter frame`.
- **Impact:** Real applications and their dependencies log to stdout. The error does not say that logging caused it.
- **Solution:** In `serveAgent` on process stdio, capture the protocol writer and redirect other `process.stdout` writes to stderr. Show the offending line in the default error. The stdio protocol itself can stay.
- **Acceptance:** R10 passes; the log appears under `--verbose`.

## DX-05: Startup failures hide the cause

- **Severity:** P1. **Confidence:** High. **Effort:** 1 d.
- **Component:** `core/src/execute.ts:216` (setup errors return before stderr is attached).
- **Repro:** pnpm consumer, agent `node --import tsx agent.ts`, `causign run --verbose`: only `setup-error: Disconnected during handshake`.
- **Impact:** The most common first-integration failure gives no clue. `docs/results-and-security.md` says to inspect stderr, which is not shown.
- **Solution:** Attach bounded stderr, exit code and the command to setup diagnostics.
- **Acceptance:** The repro output contains Node's module-not-found message.

## DX-06: Agent-side approval handlers do not work under the runner

- **Severity:** P2. **Confidence:** High. **Effort:** 1 d.
- **Component:** `core/src/execute.ts:409`, `sdk/src/bridge.ts` (`options.approval`).
- **Repro:** R15: handler supplied, no scenario rules: `ERROR Unresolved approval`.
- **Impact:** A documented-looking option fails with an error that does not explain why.
- **Solution:** Runner must not require a rule when the adapter did not negotiate control, or remove the option.
- **Acceptance:** R15 passes or the option is gone and documented.

## DX-07: TypeScript and module-format friction

- **Severity:** P2. **Confidence:** High. **Effort:** 2 d.
- **Component:** `cli/src/discover.ts:57` (`tsconfig: false`), `packages/*/package.json` exports (only `types` and `import`).
- **Evidence:** Path aliases fail. TypeScript agents have no documented launch recipe. In a CommonJS package (`npm init -y` default), a `.ts` agent importing the SDK failed under pnpm with `No "exports" main defined`.
- **Impact:** Existing TypeScript projects need workarounds before the first test runs.
- **Solution:** Honor the consumer `tsconfig`; document one launch recipe with `tsx` as the consumer's own dependency; add a `default` export condition.
- **Acceptance:** Alias scenario and TS agent run under npm and pnpm.

## DX-08: First `pnpm add` fails

- **Severity:** P2. **Confidence:** High. **Effort:** 1–2 d.
- **Evidence:** Above. Caused by `tsx` bringing `esbuild`.
- **Impact:** The first command a pnpm user runs looks like a failed install.
- **Solution:** Keep the docs note at the top of the install section; consider Node's built-in type stripping once the minimum Node version allows it.
- **Acceptance:** The first documented command does not exit non-zero without the docs predicting it.

## DX-09: Documentation describes a different release

- **Severity:** P2. **Confidence:** High. **Effort:** 1 d.
- **Evidence:** 32 lines mention `0.1.0` across `README.md` and `docs/`. README says discovery and the report viewer are not in the published package; `0.1.1` contains them. It says five packages; there are eight. `docs/release-0.1.1.md` says unpublished. The documented `pnpm dlx ...@0.1.0` pins users to the old release.
- **Impact:** Users install an old release and believe shipped features are unavailable.
- **Solution:** One current version, checked in CI.
- **Acceptance:** No stale version or "not yet published" statement.

## DX-10: Contract errors do not name the problem

- **Severity:** P2. **Confidence:** High. **Effort:** 1 d.
- **Component:** `protocol/src/validate.ts:141`.
- **Impact:** Simple authoring mistakes take long to locate.
- **Solution:** Include `additionalProperty`, allowed keys, scenario file and ID. `oneOf` assertion errors need the same treatment.
- **Acceptance:** `assertion:` typo names the key and file.

## DX-11: CLI lacks everyday CI and debugging controls

- **Severity:** P2. **Confidence:** High. **Effort:** 3 d.
- **Component:** `cli/src/main.ts:20`.
- **Description:** No filter by scenario ID, no JUnit or JSON reporter, results only under a timestamped directory, no flags for limits (5 s interception and 10 s handshake are fixed from the CLI). `inspect` imports user code, which is documented.
- **Impact:** Hard to run one failing scenario or to show per-scenario results in CI.
- **Solution:** `--scenario <id>`, `--reporter junit`, a stable `latest` pointer.
- **Acceptance:** A GitHub Actions job shows per-scenario results.

## Debugging and evidence

Console output with expected, observed, reason and evidence IDs is good. The local report viewer exists and its automated tests pass; it was **not** exercised in a browser during this audit. Report history issue: OPS-04.
