# Release engineering and readiness

Baseline: `main` at `665ff19`, 2026-12-02.

## State

| Item                  | State                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Repository versions   | all eight `0.2.1`                                                                                                               |
| npm `latest`          | all eight `0.2.1`, matching                                                                                                     |
| Provenance            | `0.2.1` only. `0.2.0` and earlier have none                                                                                     |
| Published tarballs    | reviewer: `dist` matches `src` one to one, no tests or build info, no `workspace:` left                                         |
| Tags, GitHub Releases | none                                                                                                                            |
| Changelog             | per-version notes in `docs/release-*.md`; no changelog file                                                                     |
| Branch protection     | none; no rulesets                                                                                                               |
| `prd` environment     | `main` only, one reviewer who may approve their own run, administrators may bypass                                              |
| CI on `665ff19`       | run 46973043271: **failure**. `acceptance (macos-15, arm64)` was cancelled, never picked up by a runner. Five other jobs passed |
| Publish of `0.2.1`    | run 46973893168: success                                                                                                        |

## What happened with 0.2.1

- 21:19:13 UTC: push acceptance for `665ff19` started.
- 21:23:57: publication was dispatched while it was still running.
- 21:26:26: macOS passed in the pull-request run for `06838f4`, whose tree is identical to `665ff19` (`93f992c`).
- 21:26:40 to 21:27:18: the publish step ran.
- 21:34:15: the push run's macOS job was cancelled; the run ended as a failure.

So the published content had passed all six jobs on an identical tree seconds before publication. Nothing required that, and the commit that was published has no green acceptance run of its own. See AUD-09.

## Compatibility

| Claim                        | Tested by CI                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| Node `>=22`                  | no; only 24.21.0. Reviewer smoke test on 22.0.0: `causign --help` and imports worked. No suite run |
| Windows x64, Linux x64/ARM64 | yes                                                                                                |
| macOS ARM64                  | yes, subject to hosted runner capacity                                                             |
| `ai >=7.0.100 <7.1.0`        | floor and newest patch, for the Vercel and acceptance tests only                                   |
| Python agent                 | 3.12.10                                                                                            |

## Release gates to adopt

1. All six acceptance jobs succeeded on the exact commit being published, checked by the publish workflow itself. Cancelled and skipped count as failure.
2. A Node 22 job on at least one Linux and one Windows runner, or `engines` narrowed to what is tested.
3. A ruleset on `main` that requires the same checks.
4. Split publication: build, test and pack without publishing rights; publish the tested archives in a second job that holds `id-token: write` and installs nothing. Pin actions by commit.
5. After publication, confirm provenance for every `name@version`, then create the tag and GitHub Release.
6. Refuse to finish a partial publication from a different commit.

## Recovery

Publication skips versions already present and publishes in dependency order, so re-running the same commit after a partial failure is safe. Re-running from a newer commit without a version bump would publish different content under the same version for the remaining packages (reviewer, from code).

## Owner actions that need no code

- Re-run the failed macOS job so `665ff19` has a green run.
- On npm, set each package to require two-factor authentication and disallow tokens, and revoke old tokens.
- Decide on a security advisory and deprecation note for `0.1.x`, and deprecate the `0.0.0-stage` placeholders.
- Tag `495e932` as `v0.2.0` and `665ff19` as `v0.2.1`.

## Readiness for v0.3.0

Not ready to start releasing: gate 1 and findings V3-01 and V3-02 should land first. Nothing here requires withdrawing `0.2.1`.
