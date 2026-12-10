# Documentation and branding report

2026-12-10. Branch `docs/0.3.0-overhaul`, from `release/v0.3.0` at `da27f88`.
Local only: not pushed, not merged. Versions unchanged.

## Before and after

| Area       | Before                                      | After                                                                 |
| ---------- | ------------------------------------------- | --------------------------------------------------------------------- |
| Identity   | Generic three-card banner                   | Mark, logo (light and dark), icon, banner and social preview          |
| README     | Long overview                               | Problem, quick start, real integration, replay, compatibility, limits |
| Guides     | Topic pages                                 | Eleven tutorials, reference, explanations, index by goal              |
| Examples   | `.mjs` fixtures the CLI could not run as is | Nine runnable projects with a test that fixes their verdicts          |
| Validation | Formatting                                  | Links, anchors and embedded files checked by `pnpm test`              |
| Screens    | One old capture                             | Five captures of real runs with synthetic data                        |

## Inconsistencies fixed

- `examples/vercel/causign.config.json` pointed at a path that did not exist and
  was never discovered.
- Examples imported the monorepo's `dist` folders.
- The examples README said `console.log` was not redirected.
- The Vercel adapter README said it had no replay.
- The adapters guide listed model replay under unsupported.
- The development guide named an old Vitest version.

## Validation

| Check                                                  | Result                                       |
| ------------------------------------------------------ | -------------------------------------------- |
| Tests, Windows 11, Node 26.13.1                        | 841 passed, 6 skipped                        |
| Tests, Linux (Docker), Node 22                         | 840 passed, 7 skipped                        |
| `test:packed`, `pnpm audit`, lint, typecheck, Prettier | pass                                         |
| Examples installed from this branch's archives         | as documented                                |
| Examples with published `0.2.2`                        | all run except `support` and `devops`        |
| Relative links, anchors, embedded files                | pass                                         |
| Mermaid diagrams                                       | 4 of 4 render                                |
| TypeScript blocks with imports, compiled once          | no unknown API; fragments need app variables |
| README rendered locally: light, dark, 390 px           | readable                                     |

## Not validated and limitations

- The README was rendered locally, not by GitHub. External links and badges were
  not checked by a script.
- TypeScript blocks are not compiled in CI.
- Tutorial expected outputs are abridged from real runs and are not rechecked
  automatically; the example verdicts are.
- The CI workflow in the tutorials was not run in a consumer repository.
- Code inside the banner is not legible at phone width; the headline is.
- The audits and designs under `docs/` were not revised.
- No live model provider was used.

## Findings outside documentation

Not changed:

- The report viewer keeps its old logo and has no favicon (a 404 in the console).

## Proposals for GitHub settings

Not applied.

- Description: `Behavioral contract testing for AI agents. Verify what agents do, not just what they say.`
- Topics: `ai-agents`, `testing`, `llm`, `agent-testing`, `typescript`, `vercel-ai-sdk`, `ci`
- Social preview: upload `docs/assets/social-preview.png`.

## Assessment

| Aspect                  | Assessment                                                       |
| ----------------------- | ---------------------------------------------------------------- |
| Visual quality          | Consistent identity; the viewer still differs                    |
| Developer onboarding    | First run in five commands without credentials                   |
| Technical accuracy      | Examples and embedded files tested; prose reviewed by one author |
| Completeness            | Requested pages exist; per-API reference is concise              |
| Example reproducibility | High: every folder runs in tests                                 |
| Release readiness       | Docs ready for review; release decisions are unchanged           |
