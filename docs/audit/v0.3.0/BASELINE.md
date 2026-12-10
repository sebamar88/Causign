# Baseline for 0.3.0

Commit `2fa2e2f81becd3d30a547b03925aa6b62e4ff358` (`main`), 2026-12-10, Windows 11
x64, Node 26.13.1, pnpm 11.25.0. All eight packages are `0.2.2`.

| Gate                              | Result                                                    |
| --------------------------------- | --------------------------------------------------------- |
| `pnpm install --frozen-lockfile`  | pass                                                      |
| `pnpm check:generated`            | pass                                                      |
| `pnpm format:check`               | fails only on an untracked local `.claude/`               |
| `pnpm lint`, `typecheck`, `build` | pass                                                      |
| `pnpm test`                       | 62 files; 721 passed, 1 skipped                           |
| `pnpm test:coverage`              | statements/lines 80.27%, branches 84.37%, functions 88.4% |
| `pnpm test:packed`                | pass                                                      |
| `pnpm audit`                      | 20 advisories: 4 critical, 5 high, 10 moderate, 1 low     |
| `git fsck --full`                 | dangling objects only                                     |

Not run here: Node 22 and the other operating systems (CI covers them).

## Differences between the documents and the code

| Item                                                                                          | Kind                                         |
| --------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `RELEASE_READINESS.md` and `FINDINGS.md` describe `665ff19`; most P1 findings are since fixed | stale documents; `ROADMAP.md` has the status |
| AUD-01 and AUD-02 are merged and unreleased                                                   | accurate                                     |
| AUD-03, AUD-06, AUD-07, AUD-08, V3-06, V3-12 to V3-14 are open                                | confirmed or documented limitations          |
