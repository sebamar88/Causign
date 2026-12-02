# Current state

Audited: `main` at `230e249`, npm `0.1.1`. Audit date: 2026-12-01.

## Verification performed

| Check                                             | Result                                                                                  |
| ------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`, `pnpm build`    | Pass. One pnpm warning: a bin shim could not be created before first build              |
| `pnpm test`                                       | 38 files, 451 passed, 1 skipped                                                         |
| `pnpm test:coverage`                              | 451 passed; 85.2% statements and lines, 86.38% branches, 93.93% functions               |
| `pnpm format:check`, `lint`, `check:generated`    | Pass                                                                                    |
| `pnpm test:packed`                                | Pass: 8 archives installed offline, seven scenarios, external plugin, report viewer     |
| Clean npm and pnpm consumers                      | See [developer experience](DEVELOPER_EXPERIENCE.md)                                     |
| Adversarial, protocol, acceptance and Vercel runs | See [correctness](EVALUATION_CORRECTNESS.md) and [real-world](REAL_WORLD_VALIDATION.md) |
| GitHub CI run history, repository metadata        | **Not checked** (`gh` not authenticated)                                                |
| Linux, macOS, ARM                                 | **Not run here**; CI workflow declares them                                             |

Coverage is high and does not measure the gaps found: the suite tests that implemented assertions compute correctly, not that wrong agent behavior fails.

## Architecture

```
protocol  schemas, generated types, lifecycle state machine
  core      compile, negotiate, process transport, assertions, trace
  sdk       scenario DSL, serveAgent bridge, mocks
    adapter-vercel
  runtime   discovery scanning, plugins, native process bridge
    adapter-codex, adapter-claude-code
cli       depends on core, protocol, runtime, both native adapters
```

- **Lifecycle:** CLI imports config and `*.causign.ts` through `tsx` → `prepareScenario` → one process per scenario → `hello` / `adapter.ready` / `configure` → capability negotiation → immutable plan → `run.start` → events validated by `ProtocolSession` → runner answers interceptions with `tool.mock` and approvals with `approval.resolve` → terminal → assertions → artifacts.
- **Discovery of scenarios:** recursive from the config directory; symlinks and build folders skipped; duplicate IDs rejected.
- **Capabilities:** 13 known; unknown ones ignored; missing required ones give `INCOMPATIBLE`.
- **Evidence:** `results.json`, `plan-N.json`, `trace-N.json` in a unique directory.
- **Exit codes:** 0 pass/skip, 1 fail, 2 error, 3 incompatible, 130 interrupted.
- **Public surface:** every package exports its entry module; core exports `runSuite`, `runScenario`, `executePlan`, transport and evaluator types. No stability statement.
- **Extension points:** protocol adapters, `serveAgent`, evaluator modules, discovery and execution plugins.

## Published versus `main`

Compared by transpiling and formatting both the published `dist` and a local build.

- Semantically identical JavaScript: `protocol`, `sdk`, `runtime`, `adapter-vercel`, `adapter-claude-code`.
- Differing: `core/transport/process.js` (lint-era change), `cli/report/web/client.js` and `navigation.js` (scroll fix after publication), `adapter-codex/translate.js` (duplicate `thread.started` rejection).
- Type declarations and schemas were not compared.
- Registry versions: `core`, `cli`, `adapter-vercel` have `0.1.0`, `0.1.1`; `protocol`, `sdk` also `0.0.0-stage`; `runtime` and native adapters only `0.1.1`. No git tags exist.

## Released, unreleased, experimental, documented only

- **Released in `0.1.1`** although docs say otherwise: report viewer, discovery, runtime plugins, native adapters.
- **Unreleased:** the three fixes above.
- **Experimental or inert:** Codex execution (always throws; its translator is not wired in), Claude output profile (one CLI version), discovery.
- **Implemented but unreachable from the runner:** `tool.proceed` and `tool.reject` commands (runner only sends `tool.mock` and `approval.resolve`), so runner-driven rejection does not exist; SDK `approval` handler (DX-06); `run.cancel` is never sent by the runner, which closes the process instead.
- **Documented only or overstated:** "five packages"; security-evidence positioning (SEC-04).

## Technical debt

- Three packages (`runtime`, `adapter-codex`, `adapter-claude-code`) and the discovery command serve a path that cannot yet test tool behavior for either native agent, yet ship as CLI dependencies.
- `canonical()` is duplicated in `core/src/compile.ts` and `core/src/assertions/semantic.ts`; capability requirement tables are duplicated in `sdk/src/dsl.ts`, `core/src/compile.ts` and `core/src/assertions/evaluate.ts`.
- No `TODO` sweep or full dead-code analysis was performed.

## Overall

Careful engineering in the protocol and transport layers; narrow evaluation layer; broad peripheral surface relative to that core.
