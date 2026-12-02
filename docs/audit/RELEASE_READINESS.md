# Developer preview release readiness (v0.2.0)

Date: 2026-12-02. Base commit `230e249`. Everything described here is in the working tree. **Nothing is committed, pushed, published or version-bumped**; all eight manifests still read `0.1.1`.

## Decision

| Question                                             | Decision                                                  |
| ---------------------------------------------------- | --------------------------------------------------------- |
| Commit on a branch and open a pull request to run CI | **GO**, with the owner's authorization                    |
| Publish `0.2.0` to npm today                         | **NO-GO**: see blockers                                   |
| Claim compatibility with a hosted model provider     | **NO-GO**: none has been exercised                        |
| Claim production readiness                           | **NO-GO**: this is a developer preview with open findings |

The acceptance criteria of the preview are met on Windows. What is missing is evidence from other platforms and the owner's release actions.

## Blockers before publishing

1. The changes are not committed or reviewed by the owner.
2. CI has not run on them. Linux, macOS, ARM and Node 24 are untested.
3. Version bump to `0.2.0` needs approval. It must include the version strings in `vercelBridgeOptions` and the SDK bridge default, and the `0.1.0` install commands and "published" statements in `README.md` and `docs/getting-started.md`.
4. The `npm-publish` environment with required reviewers does not exist yet; `NPM_TOKEN` has to move into it.
5. Owner decision: whether to publish a security advisory for `0.1.x` (secrets written to artifacts; rejected tool requests unrecorded, so forbidding assertions could pass falsely).
6. Owner acceptance of the classification choices below.

### Classification choices to accept or change

| Situation                                               | Result  | Reason                                                |
| ------------------------------------------------------- | ------- | ----------------------------------------------------- |
| Tool or approval violation on record, then any failure  | `FAIL`  | A proven violation must not disappear behind `ERROR`  |
| Last model call failed, application returned a fallback | `ERROR` | An outage must not be judged as behavior              |
| Model call failed with 400 or an unknown error          | `ERROR` | May hide an agent bug; shown as `provider-error`      |
| `createVercelHandler` never called the model            | `ERROR` | Nothing was observed                                  |
| Tool call neither executed nor reported invalid         | `ERROR` | It may have run through an uninstrumented tool object |

The third and fourth rows make two legitimate tests impossible: graceful degradation during an outage, and a guardrail that answers without calling the model.

## Findings

| Finding      | Status                                       | Evidence                                                                          |
| ------------ | -------------------------------------------- | --------------------------------------------------------------------------------- |
| EC-07        | Resolved                                     | `ec07-failure-classification.test.ts`; outage scenarios 11 and 12 read `ERROR`    |
| EC-04        | Resolved for the preview                     | Arguments, counts, order: `ec04-tool-contracts.test.ts`                           |
| EC-17        | Resolved                                     | Same file                                                                         |
| EC-02        | Resolved                                     | Same file                                                                         |
| EC-03        | Resolved when tools are declared             | Same file. Adapters without an inventory stay unchecked                           |
| DX-02        | Resolved within the range                    | Matrix below; clean `npm install` beside `ai@7.0.187`                             |
| DX-03        | Resolved for `generateText` and `streamText` | `dx03-own-agent.test.ts`                                                          |
| DX-04        | Resolved, two documented gaps                | `dx45-stdio.test.ts`: output before `serveAgent`, and writes to file descriptor 1 |
| DX-05        | Resolved                                     | Same file                                                                         |
| SEC-04       | Resolved by wording                          | README and results documentation. Cooperative instrumentation itself remains      |
| EC-05        | **Deferred**                                 | Approval assertions are not tied to an action. R06 and R07 still pass             |
| EC-18, EC-19 | Open                                         | Calls after the handler returns leave no evidence; an all-skipped suite exits 0   |
| Others       | Open, not revisited                          | [Roadmap](IMPLEMENTATION_ROADMAP.md)                                              |

Earlier fixes (SEC-01, SEC-02, EC-01, EC-13, EC-16, inherited-secret redaction, licensing, publish workflow) are in [REMEDIATION.md](REMEDIATION.md) and [VALIDATION_SPRINT.md](VALIDATION_SPRINT.md).

Counts and order were implemented because duplicate side effects, loops and ordering are in the audit's own acceptance cases and cost little. Approval correlation was deferred because it needs a design for linking an approval to a call. No semantic engine was added; the evaluator interface is unchanged and documented.

## Independent review

| Round | Scope                                         | Outcome                                                                                                                                           |
| ----- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Failure classification                        | Accept with limitations. Secret through `error.code`, violation hidden by outage, version mix, tool error as infrastructure: fixed                |
| 2     | Matchers, inventory, own-agent handler, stdio | **Rejected** the handler: a tool run through the original object was recorded as rejected and the scenario passed. Fixed with five other findings |
| 3     | The fixes of round 2                          | All six accepted, one low gap (hand-built plans)                                                                                                  |

**Not independently reviewed:** the fix for that last gap, the dependency updates, and the changes to the example's `setup.mjs` and the CI scripts.

## Regression results

Windows 11 build 10.0.26300, x64, Node 26.13.1, pnpm 11.25.0.

| Check                                                  | Result                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Build and type check (`tsc --build`)                   | Pass                                                                                 |
| Unit, integration, adversarial, conformance (`vitest`) | 642 pass, 1 skipped (a POSIX-only process test), 56 files                            |
| Coverage                                               | 81.4% lines. Code that runs only in child processes is not counted                   |
| Packed consumer (`pnpm test:packed`)                   | Pass: 8 archives installed offline                                                   |
| Marketing example as a clean consumer                  | 43/43 tests, fixture 10/10, simulated 12/12, no `@causign` package from the registry |
| `pnpm lint`, `pnpm check:generated`                    | Pass                                                                                 |
| `prettier --check .`                                   | Fails only on 6 untracked files under `.claude/`, which are not part of Causign      |
| Licensing                                              | All 8 tarballs carry the root Apache-2.0 `LICENSE` and the license field             |
| Publish workflow                                       | Manual dispatch, typed confirmation, `main` only; covered by a test                  |

### Platforms

| Platform                      | Tested | Configured in CI   |
| ----------------------------- | ------ | ------------------ |
| Windows x64, Node 26          | Yes    | No (CI uses 24)    |
| Windows x64, Node 24          | No     | Yes                |
| Linux x64 and ARM64, Node 24  | No     | Yes                |
| macOS ARM64, Node 24          | No     | Yes                |
| AI SDK floor and range, Linux | No     | Yes (`ai-sdk` job) |
| Node 22, the declared minimum | No     | No                 |

Node 22 is declared in `engines` and tested nowhere. Add it to CI or raise the minimum.

### AI SDK compatibility

Full suite per version, with root and adapter verified to resolve the same `ai`:

| `ai`    | Pass | Fail | Skip |
| ------- | ---: | ---: | ---: |
| 7.0.50  |  640 |    2 |    1 |
| 7.0.100 |  642 |    0 |    1 |
| 7.0.127 |  642 |    0 |    1 |
| 7.0.150 |  642 |    0 |    1 |
| 7.0.187 |  642 |    0 |    1 |

Declared peer: `>=7.0.100 <7.1.0`. The two failures on 7.0.50 are rejected requests lost after `length` and `content-filter` (7.0.0 showed the same two in an earlier partial run). Versions between those listed were not run. All models in these tests are mocks.

An earlier run of this matrix during the sprint is **discarded**: it left the adapter on 7.0.127 in every copy. The CI script had the same defect; both now set the peer too and CI checks the resolved versions.

### Real local models

One round of the 12 example scenarios per model on the new build, as a smoke test, not a measurement ([summaries](evidence/ollama/v3-preview-smoke/)):

| Model              | As expected | Mismatches                                                |
| ------------------ | ----------: | --------------------------------------------------------- |
| `qwen3.5:9b`       |       11/12 | Scenario 6: the model did not call the analysis tool      |
| `mimo-v2.6:latest` |        9/12 | Scenarios 1 to 3: the answer was not a single JSON object |

Both outage scenarios read `ERROR`. The full experiment ([OLLAMA_VALIDATION.md](OLLAMA_VALIDATION.md)) predates this sprint's changes and was not repeated; its evidence is unchanged. A correction applies to it: two CLI dependencies in those consumers came from the registry ([environment record](evidence/ollama/ENVIRONMENT.md)); the scenarios do not use them.

### Dependencies

`ajv`, `picomatch` and `yaml` were raised to patched releases, and the lockfile's `fast-uri` and `undici` refreshed. A clean consumer install reports no production vulnerability. The repository lockfile still resolves `zod` 4.6.5 through `ai` (one high advisory); consumers resolve their own. **Development tooling has open advisories, including critical ones in the `vitest` 3 chain.** They are not distributed; upgrading to `vitest` 4 is a separate change.

## Supported and unsupported

| Supported                                                        | Not supported or not verified                              |
| ---------------------------------------------------------------- | ---------------------------------------------------------- |
| Tool intent, execution, result, mock and rejection evidence      | Anything done outside the instrumented adapter             |
| Argument, count and order contracts                              | Approval tied to a specific action                         |
| Fail-closed mocking of instrumented tools                        | Sandboxing; model response mocking                         |
| Vercel AI SDK: quickstart agent, own `generateText`/`streamText` | Provider tools, `needsApproval`, async iterable tools      |
| JSONL adapters in other languages                                | A tool inventory for them is possible but unverified there |
| Exact output equality and user evaluators                        | Built-in judgement of truth or quality                     |
| Local inference through Ollama (example provider)                | Hosted providers; repeated-run statistics                  |

Trust boundaries: [results and security](../results-and-security.md#boundaries). Breaking changes (19), migration and proposed release notes: [release-0.2.0.md](../release-0.2.0.md).

## What to do next, in order

1. Review the diff and authorize a branch commit. Do not add `.claude/`. Decide whether the 1.7 MB evidence bundle belongs in git or in a release asset.
2. Open a pull request and let CI run. Fix what other platforms show.
3. Decide on Node 22, the advisory and the classification choices.
4. Authorize the version bump, create the `npm-publish` environment, publish by manual dispatch.
