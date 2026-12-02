# Real-world validation sprint: record

Status on 2026-12-02: **the work that needs no model provider is done except Linux, macOS and CI runs. No request has reached a real model.** Nothing is committed, pushed, published or version-bumped.

Environment: Windows 11, Node 26.13.1, pnpm 11.25.0.

## Update: local real-model validation

The owner restricted validation to two local Ollama models. That run is done and recorded in [real-model validation](OLLAMA_VALIDATION.md). It supersedes the statements below that no request has reached a real model; no request has reached a **hosted** model. Verdicts: local-model demo ready with disclosures, hosted-provider demo not ready, developer preview not ready, production not claimed.

## Verdicts

| Target                                       | Verdict                                                                                                                                                                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demo with deterministic and simulated models | Ready, with the limitations below                                                                                                                                                      |
| Demo with a real LLM agent                   | **Not ready: never run**                                                                                                                                                               |
| Developer preview                            | **Not ready.** Real-model validation is missing, nothing is committed or released, the published `0.1.x` packages do not contain these fixes, and the adoption blockers below are open |
| Production                                   | Not claimed                                                                                                                                                                            |

## Repository verification

| Check                                                 | Result                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm test`, `pnpm test:coverage`                     | 51 files; 585 passed, 1 skipped (Windows platform skip). Line coverage 84.17%            |
| `pnpm lint`, `pnpm typecheck`, `pnpm check:generated` | Pass                                                                                     |
| `prettier --check .`                                  | Fails only on 6 untracked files under `.claude/skills/`, which are not part of this work |
| `pnpm test:packed`                                    | Pass: 8 archives, each checked for the Apache-2.0 `LICENSE` and copyright line           |

## Closing the remediation sprint

The two outstanding changes (lost-request rule in the SDK bridge; redaction test correction) were reviewed by separate subagents: both **accept with limitations**. All five P0 fixes were challenged again with the same verdict. Open, low: a lost request followed by a legitimate approval flow; deeply nested mock response values; abort, mid-loop provider errors, streaming and non-Windows pipes; a renamed or nameless `0.1.1` Vercel adapter on the new SDK can still `PASS` with no tool events; the schema walk samples only the first `oneOf` branch.

The reviewer found that the redaction schema walk would not catch missing redaction of object keys or arrays. The sample now covers both. Mutation check on the built redaction module: 11 of 11 mutants fail the redaction tests, with a green baseline (41 tests).

## License

Apache-2.0, `Copyright 2026 Sebastián Martínez`, in the root and all eight packages. Checked: one author in `git log`; runtime dependencies are Apache-2.0, MIT, ISC, BSD-3-Clause or `AFL-2.1 OR BSD-3-Clause` (`pnpm licenses list --prod`). Dev dependencies were not reviewed. This is not legal advice.

## Security work before a real credential

- **Inherited credentials (SEC-03, partial).** Inherited values with credential-looking names, connection URLs with a password and the password alone are redacted. Synthetic sentinels only.
- **Budget guard** (example only, not in core): reserves the worst-case cost on disk before each request; refuses other models, hosts, redirects, unknown body fields, non-text content and invalid `max_tokens`; remote ledger fixed in the account home directory.
- **Publish workflow:** manual dispatch with a `publish` confirmation, `main` only, `npm-publish` environment. The remote repository keeps the old workflow until this is committed and pushed. Required reviewers and the scope of `NPM_TOKEN` must be set in GitHub.

Independent review: two rounds, each finding real defects that were then fixed (late-loaded keys, over-redaction of CLI output, redirect forwarding the key, negative `max_tokens` adding budget, ledger reset through environment variables, identifiers printed by `inspect`). A third review of only the last fixes: **accept with limitations; remote mode safe to run** with these conditions: only `node harness.mjs remote --confirm-spend`; a dedicated key with a provider-console spend limit of USD 2 or less; do not delete `~/.causign-validation/remote-ledger.json` or run from a second account or machine; leave `MARKETING_CAP_USD` unset. It did not run remote mode end to end in that round.

Open from that review (low, not fixed): `plan-1.json` keeps a credential interpolated into `agent.cwd` or `command`; the password of a connection URL set in `agent.env` is not redacted on its own; a percent-encoded password that decodes to a very short string could over-redact.

## Provider compatibility (RW-01)

`ai@7.0.127` requires exactly `@ai-sdk/provider@4.0.21` and `provider-utils@5.0.53`. By registry metadata, matching releases are `@ai-sdk/anthropic` 4.0.70 and 4.0.71, `openai` 4.0.83 and `google` 4.0.87. Only Anthropic 4.0.71 was exercised with the pinned SDK. One smoke scenario also passed with `ai@7.0.187` and `@ai-sdk/anthropic@4.0.113` against a local fake server.

Adapter and P0 request, recording, value and mock suites (8 files, 106 tests) in throwaway copies of the repository with `ai` replaced:

| `ai`                               | Result                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------- |
| 7.0.0, 7.0.50                      | 104 passed, **2 failed** (EC-16: truncated and content-filtered requests) |
| 7.0.100, 7.0.127, 7.0.150, 7.0.187 | 106 passed                                                                |

These runs use mock models. Versions between those listed were not run. The peer range stays exact: widening it is a later decision, after a real baseline. `--legacy-peer-deps` is not a supported installation path.

## Marketing analytics example

[`examples/marketing-analytics/`](../../examples/marketing-analytics/README.md), built by `setup.mjs` into an external consumer from packed tarballs. Engine and budget unit tests: 33 passed.

| Evidence category                           | Result                                                                                             | What it shows                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1. Deterministic model fixture              | 10 of 10 statuses as declared                                                                      | Contracts and runner           |
| 2. Real provider SDK, simulated HTTP server | 12 of 12 as declared; 19 requests to the local fake; ledger 0.030316 from invented usage, no money | Provider integration and guard |
| 3. Remote inference                         | **Not run**                                                                                        | Nothing                        |

The declared statuses include intended regressions: a contradicted classification and a requested forbidden tool give `FAIL`; a cost contract gives `INCOMPATIBLE`; an agent that cannot start gives `ERROR`.

**Two declared statuses record a defect.** A provider outage gives `FAIL`, not `ERROR` (scenarios 11 and 12). In scenario 12 the only assertion, `not.toHaveBeenRequested`, reads `PASS` inside that failed run (EC-07). The run never reads `PASS`.

The report viewer was driven in headless Edge: history, status counts, the failing reason and the evidence timeline render; the only failed request is `/favicon.ico` (404). Opening the system browser was not exercised.

Friction met as an external developer: `.causign.mjs` scenarios are not discovered (DX-03); `VercelModel` is not exported by the adapter; newer `ai` versions do not install (DX-02).

## Open findings, reassessed

"Demo" means the local-mode demo. None of these blocks it.

| Finding                                  | Classification                                                 | Reason                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| DX-02 exact `ai` pin                     | Adoption blocker                                               | Current projects cannot install                                                          |
| DX-03 reconstructed agent                | Adoption blocker for existing agents                           | Their settings are not exercised                                                         |
| DX-04 `console.log` breaks runs          | Adoption blocker                                               | Common in real code                                                                      |
| DX-05 hidden startup cause               | Adoption blocker                                               | The first failure is opaque                                                              |
| EC-02 no assertions passes               | Adoption blocker                                               | False green, small fix                                                                   |
| EC-03 unknown tool in negative assertion | Adoption blocker                                               | A typo disables a safety check                                                           |
| EC-07 outage reads `FAIL`                | Adoption blocker for live-model CI; disclose in any demo       | An outage looks like a regression                                                        |
| EC-12 mock error payload lost            | Deferrable                                                     | Needed only to test error handling                                                       |
| EC-17 error mocks do not count as mocked | Adoption blocker                                               | `not.toHaveBeenMocked` can falsely pass                                                  |
| SEC-03 environment inheritance           | Redaction done for the preview; allowlist is a production item | Documented limit                                                                         |
| SEC-04 claims exceed guarantees          | Adoption blocker                                               | The README tagline now states the scope; the banner image still says "security evidence" |

Smallest proposed remediation for EC-07, **not implemented**: let a handler report an infrastructure failure as `run.errored`, and have the Vercel adapter do so for provider API and transport errors. It changes the SDK and adapter contract and needs its own tests.

## Remaining before the sprint is done

1. One minimal remote scenario, then selected repeats within USD 2, with models, tokens, latency and variability recorded here. Needs `ANTHROPIC_API_KEY` set locally by the owner.
2. Linux, macOS and CI runs.
