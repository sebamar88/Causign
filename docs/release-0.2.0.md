# Causign 0.2.0 release preparation

Status: **draft. Not published, and no manifest version has been changed** (all eight packages still read `0.1.1`). Publishing needs the owner's explicit authorization.

**Causign: Behavioral Contract Testing for AI Agents.** Verify what agents do, not just what they say.

A developer preview. A `PASS` means the declared assertions passed on what the instrumented adapter reported. It is not a guarantee of agent safety, factual accuracy or complete business correctness. Causign does not see calls made outside the adapter and is not a sandbox.

## Supported scope

- Runner, CLI, SDK and protocol `causign/1` for JS/TS and JSONL adapters.
- Vercel AI SDK adapter: `ai` `>=7.0.100 <7.1.0`, either the quickstart agent or your own `generateText`/`streamText` call.
- Verified inference: local Ollama (`qwen3.5:9b`, `mimo-v2.6`) through the example's own provider, and mock models. **No hosted provider has been exercised.**
- The Codex and Claude Code adapters and discovery are unchanged previews, not covered by this validation.

## New

- Argument matchers (partial or exact, nested), `toOnlyHaveBeenRequestedWith`, call counts (`times`) and request order (`expect.sequence`).
- `createVercelHandler` to test your own AI SDK calls, including `streamText`.
- Provider failures read `ERROR` with a code; `InfrastructureError` and `providerFailure` for your own model calls.
- Tool inventory: assertions that forbid a tool the agent does not have are rejected.
- `console.log` no longer breaks a run; startup failures show the command, exit status and stderr.

## Security fixes

- Values from `agent.env` are no longer written to output, plans, traces, results or reports.
- Inherited environment variables with credential-looking names, and inherited connection URLs that carry a password, are now redacted too.
- On Windows, bare executable names are no longer resolved from the working directory.
- A mistyped mock can no longer let the real tool run: with mocks declared, unmocked tools are blocked.
- Rejected or invalid tool requests from the AI SDK are recorded; when evidence is known to be incomplete the result is `ERROR`.
- Tool values reach the agent unchanged.

Anyone who shared `0.1.x` artifacts from a run with a real key should rotate that key. Old artifacts are not rewritten.

## Breaking changes

1. Scenarios with mocks block unmocked tools. Opt out with `unmockedTools: "allow"`.
2. Adapters without the `intercept.all` capability are `INCOMPATIBLE` for mocked scenarios.
3. Plans and `inspect` output hold `[redacted]` for environment values; `openProcess(plan.agent)` throws.
4. `executePlan` refuses a mocked plan without `unmockedTools`.
5. Windows bare commands no longer resolve from the working directory or relative `PATH` entries.
6. `callTool` and the Vercel wrapper no longer reject non-JSON tool values.
7. `AgentContext` gains `declineTool` and `unobservable`.
8. The new SDK and runner refuse request evidence from the `0.1.1` Vercel adapter.
9. Tool error messages over 4096 characters are replaced by a note.
10. A caught, unrecordable request ends the run as `ERROR`.
11. Text printed by the CLI, and recorded data, may show `[redacted]` where an inherited credential value appears. A short ordinary value under a credential-looking name can be redacted by mistake.
12. A scenario without assertions (and without `skipReason`) is `ERROR`.
13. A forbidding assertion about a tool the adapter does not declare is `ERROR`. Fix the name, or pass `{ undeclared: true }`.
14. Failed model calls read `ERROR`, not `FAIL`. A domain failure reads `FAIL` even with output assertions.
15. A tool or approval violation on record makes the scenario `FAIL` even if the run was then interrupted.
16. `toHaveBeenMocked` also matches mocks that returned an error.
17. `@causign/sdk` is now a peer dependency of `@causign/adapter-vercel`.
18. `console.log` and other `process.stdout` writes are recorded as stderr diagnostics, also on `PASS`.
19. `observeModel` is internal and its signature changed.

## Compatibility

| Component        | Requirement                                                                                         |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| Node.js          | 22 or later                                                                                         |
| `@causign/*`     | All packages at the same version. Mixing with `0.1.1` is unsupported and can produce a false `PASS` |
| `ai`             | `>=7.0.100 <7.1.0`. Tested: 7.0.100, 7.0.127, 7.0.150, 7.0.187. 7.0.0 and 7.0.50 fail two tests     |
| Provider package | Match your AI SDK. No hosted provider is verified                                                   |

## Migration

1. Upgrade every `@causign/*` package together.
2. Run each mocked scenario. A new `contract:unmocked-tool` failure means a tool is called without a mock: add the mock, fix its name, or set `unmockedTools: "allow"`.
3. Custom adapters: advertise `intercept.all` only if every unmocked call can be blocked, and report declined requests.
4. Custom `AgentContext` implementations: add `declineTool` and `unobservable`.
5. Code that replays recorded plans must supply the configured agent, not the redacted one.
6. Add an assertion to any scenario that had none.
7. Install `@causign/sdk` at the same version as the Vercel adapter.
8. Review scenarios that expected `FAIL` for an outage; they now read `ERROR`.

## Verified

See the [release readiness report](audit/RELEASE_READINESS.md) for counts and what was actually run.

## Not verified

- Any hosted model provider.
- Linux, macOS, ARM and GitHub CI for these changes. They are configured, not run.
- Opening the report from `causign report` in the system's default browser on Windows.

## Known limitations

- Approval assertions are not tied to a tool, its arguments or ordering (EC-05).
- Adapters that declare no tools cannot catch a misspelled name in a forbidding assertion.
- Tool calls attempted after the handler returns leave no evidence (EC-18).
- A suite in which everything is skipped exits 0 (EC-19).
- Reaching `maxSteps` does not by itself fail a scenario.
- No repeated-run statistics; run live models several times and compare yourself.
- Redaction is best effort: not covered are credentials under unremarkable names, encoded or split copies, logged tokens fetched at run time, output an evaluator writes directly to the console, and artifacts written by earlier versions.
- The agent still inherits the whole parent environment.
- Other open findings: see the [audit](audit/).

## Release procedure

The publish workflow now runs only by manual dispatch with a `publish` confirmation. Before the first release from it: create the `npm-publish` environment with required reviewers and move `NPM_TOKEN` into it. Merge the workflow change no later than any manifest edit.
