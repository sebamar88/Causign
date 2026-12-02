# Developer preview release readiness (v0.2.0)

> **Update, 2026-12-02:** `0.2.0` was published; all eight packages were verified on npm and the starter passed from a clean install on Windows. The text below is the assessment made before publication. Commit identifiers were updated after the history was rewritten to remove an attribution line; file contents did not change.

Date: 2026-12-02. The preview was merged to `main` in pull request 10 (`4766406`). The version bump to `0.2.0` is proposed in the pull request that follows. **Nothing has been published**; npm still serves `0.1.1`.

## Decision

| Question                                         | Decision                                                  |
| ------------------------------------------------ | --------------------------------------------------------- |
| Publish `0.2.0` once the blockers below are met  | **GO**, by approved manual run                            |
| Claim compatibility with a hosted model provider | **NO-GO**: none has been exercised                        |
| Claim production readiness                       | **NO-GO**: this is a developer preview with open findings |

## Blockers before publishing

1. Merge the version bump.
2. CI on `main` passes for that merge.
3. The owner starts the publish workflow and approves the `prd` environment, which is restricted to `main`.

Open owner decisions that do not block the run:

- A security advisory for `0.1.x` (secrets written to artifacts; rejected tool requests unrecorded, so forbidding assertions could pass falsely). The details became public when this repository received the audit documents, which favours publishing the advisory and the release soon.
- Deleting the repository-level `NPM_TOKEN` secret, after a publication with the environment secret has worked.
- Acceptance of the classification choices below.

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

GitHub CI on `80c398b` (pull request 10), Node 24.21.0:

| Platform                       | Result                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| Linux x64 (Ubuntu 24.04)       | Pass                                                                                        |
| Linux ARM64 (Ubuntu 24.04)     | Pass                                                                                        |
| Windows x64                    | Pass                                                                                        |
| macOS ARM64                    | Pass in one run. The duplicate run was cancelled because no hosted runner picked up the job |
| AI SDK floor and range, Linux  | Pass                                                                                        |
| Windows 11 x64, Node 26, local | Pass                                                                                        |
| Node 22, the declared minimum  | **Not tested anywhere**                                                                     |

The first CI run failed for two reasons outside the product code: a test limit of 5 seconds too short for tests that start processes, and a newer `ubuntu-latest` image without Python 3.12.10. Both were fixed in `80c398b`.

Add Node 22 to CI or raise the minimum.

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

1. Merge the version bump and wait for CI on `main`.
2. Start the publish workflow from `main`, type `publish`, approve the environment.
3. Install `@causign/cli@0.2.0` from npm in a new folder and run the quickstart.
4. Decide on the advisory, Node 22 and the repository secret.
