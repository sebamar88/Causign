# Developer experience review

An independent reviewer used the published `0.2.1` packages in empty directories on Windows (Node 26.13.1). The coordinator re-checked the items marked **verified**. `pnpm test:packed` (coordinator) also passed with a clean offline consumer.

## First run

`npx` flow: `init`, `inspect`, `run` gave `PASS sample-greeting` in about 6 s (the cache may have been warm). A `pnpm add` project: about 10 s.

## What works well

- The starter needs no credentials and is deterministic.
- A first SDK agent with mocks passed five matchers on the first attempt; the Vercel adapter worked with a mock model and showed that the real tool did not run.
- Good messages for unknown agent, unknown option, unused mock, polluted stdout, invalid `times`, and undeclared tool names.
- Exit codes matched the README table in every case tried.
- The report server binds to loopback and needs its token.

## Problems

| ID     | Severity | Problem                                                                                                            |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------ |
| V3-05  | P2       | A handler exception gives `FAIL` with no reason in the console or `results.json`; only the trace has it (verified) |
| V3-07  | P2       | Bridge examples omit `tools`, so a misspelled forbidden tool passes                                                |
| V3-06  | P2       | `.not` is typed `any`; a typo after `.not` compiles (verified in `dsl.d.ts`)                                       |
| AUD-10 | P2       | `docs/protocol-v1.md` calls a missing document its approved design (verified)                                      |
| V3-13  | P3       | The items below                                                                                                    |

V3-13, smaller items (reviewer unless marked):

- A missing config prints a Node module-resolution error instead of "run `causign init`".
- `docs/agent-discovery.md` says discovery is not in the 0.1.0 CLI, tells readers to build from source, and contains a local user name and home paths (verified).
- The "keep your own agent code" example in `docs/adapters.md` does not type-check (`input.question` on unknown JSON).
- An agent that exits 0 without `serveAgent` reports "Disconnected during handshake" with no hint. The handshake timeout is separate from the scenario `timeoutMs` and the message does not say so.
- No `--version`, no per-command help.
- No document says how to run a TypeScript agent. On Node 22 before 22.18, `node agent.ts` does not work.
- `pnpm add -D @causign/cli @causign/sdk` exits 1 on the ignored `esbuild` build script. This is documented and the run still works.
- The Vercel package README points to a repository path that is not in the package.
- Installing the CLI also installs the two preview adapters.

## Maturity vocabulary

The documents are honest but use "preview", "output only", "instrumented" and "unsupported" loosely. One table would remove the guesswork:

| Adapter or surface | Status                | Observes tools           | Controls tools                   |
| ------------------ | --------------------- | ------------------------ | -------------------------------- |
| SDK bridge         | developer preview     | calls through `callTool` | calls through `callTool`         |
| Vercel AI SDK      | developer preview     | wrapped tools and model  | wrapped tools                    |
| Claude Code        | earlier preview       | no, output only          | tools disabled, nothing asserted |
| Codex              | discovery only        | no                       | execution refused                |
| Own JSONL adapter  | protocol              | what it reports          | what it honors                   |
| Approval binding   | planned, not designed | no                       | no                               |

## Friction worth removing, in order

1. Show why a run failed (V3-05).
2. Pass `tools` in every bridge example (V3-07).
3. Type `.not` (V3-06).
4. Fix the missing-config message and the stale discovery document.

None of these hides an architectural idea; each makes one visible.

## Not covered

`run --open`, interruption, an `INCOMPATIBLE` run through the published CLI, and Node 22.
