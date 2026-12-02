# Security and trust boundaries

Baseline: `main` at `665ff19`, 2026-12-02. Causign is a testing tool. It is **not** a sandbox. All reproductions used fake sentinel values.

## Trust boundary of each guarantee

| Claim in a `PASS`                     | Holds only if                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| A tool was not requested or executed  | Every effect goes through the instrumented path, the adapter reports honestly, and nothing happens after it returns |
| A tool was mocked or blocked          | The adapter obeys the runner's decision                                                                             |
| Approval was requested, granted       | Some approval in the run. Not a particular action, argument or order                                                |
| Output equals or satisfies            | The adapter reports the real output; the evaluator is correct                                                       |
| Arguments, counts, order              | As the first row; unrecorded values give no verdict                                                                 |
| Latency, cost                         | Latency is measured by the runner; cost is reported by the adapter                                                  |
| Tool names are checked against a typo | The adapter declares its tools                                                                                      |

An adapter, a config file, a scenario file, a plugin or an evaluator is trusted code. A hand-written adapter can fabricate any evidence it likes; Causign checks that the story is consistent, not that it is true.

## Findings

| ID     | Severity | Exploitability                                         | Summary                                                                |
| ------ | -------- | ------------------------------------------------------ | ---------------------------------------------------------------------- |
| V3-03  | P2       | Needs a broken frame and a serializer that escapes `/` | An environment secret in another JSON spelling is written to the trace |
| V3-09  | P2       | Needs a compromised dev dependency or moved action tag | The whole publish job can mint an npm publishing identity              |
| AUD-06 | P2       | Ordinary use                                           | Children inherit every variable; unnamed secrets and arguments persist |
| AUD-07 | P2       | Development machines and CI only                       | 17 advisories in dev tooling; none ship in a Causign package           |
| V3-10  | P2       | Needs a compromised account or token                   | No branch protection; versions before 0.2.1 lack provenance            |

No P0 or P1 security defect was found.

## Dependencies

- `pnpm audit`: 17 advisories (4 critical, 3 high, 9 moderate, 1 low). Critical and moderate entries come from `vitest` 3.2.4 and its coverage chain. The Vitest UI server, which one critical advisory needs, is not used.
- `pnpm audit --prod`: 1 high, `zod` 4.6.5 (GHSA-mrhx-c7xc-m3w5), reached through `ai`. `ai` is a peer dependency of `@causign/adapter-vercel` and `zod` is a peer of `ai`: consumers resolve their own copy. This finding is about the repository lockfile, not the published packages.

## Controls that held

Reported by the security reviewer with live checks unless noted.

- Report server: loopback only, exact `Host` check, cross-site `Origin` refused, random bearer token compared in constant time, strict CSP, `textContent` rendering, `GET` only.
- Report files: symlinks refused, file identity checked, reads capped.
- Frames, traces, message count and stderr are bounded. A 200,000-level nested payload failed cleanly.
- Discovery on a hostile repository ran no code; YAML aliases and TOML `__proto__` did nothing.
- Every spawn uses `shell: false`. On Windows bare names resolve to `.com` or `.exe` on absolute `PATH` entries.
- Redaction covers nested values and object keys, credential-named inherited variables and passwords in connection URLs (coordinator and reviewer).
- Replaying a plan with redacted placeholders is refused.
- `0.2.1` packages carry SLSA provenance; the workflow stores no npm token. The coordinator confirmed no `NPM_TOKEN` secret remains in the repository or the `prd` environment.

One reviewer report contained the text `--dangerously-skip-permissions`, which the tooling flagged. It is the name of a hostile test agent definition that discovery rejected; nothing acted on it.

## Documented limits that remain

Transformed secrets (base64, URL encoding, hashes, split values), secrets that did not come from the environment, identifiers such as tool names and operation ids, writes to file descriptor 1, child processes, and anything an agent does outside `callTool`.

## Not checked

Grandchild process survival by the coordinator (the permission classifier refused a command that included a detached process, and it was dropped), POSIX process trees, forged frames from a subprocess sharing stdio, decoder CPU cost on very large input, and the contents of credential files.
