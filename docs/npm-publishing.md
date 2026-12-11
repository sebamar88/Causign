# npm publishing

Merging never publishes. The owner dispatches the `Publish npm packages` workflow from `main` (Actions > Publish npm packages > Run workflow):

| Input      | Meaning                                                                  |
| ---------- | ------------------------------------------------------------------------ |
| `commit`   | Full SHA of the `main` commit you reviewed; it must be the head          |
| `version`  | Version to publish; every package manifest must already say it           |
| `dry_run`  | Default on: pack, test and print the plan, publish nothing               |
| `historic` | Allow a version older than the current dist-tag, published as `backport` |

Run it with `dry_run` on first, read the `plan` job, then run it again with `dry_run` off.

## Stages

1. `authorize` checks the branch, commit and version.
2. `acceptance` runs the whole [CI workflow](ci.md). Its `pack` job builds and packs the eight archives once and writes `manifest.json` (commit, names, versions, SHA-256). Every acceptance runner installs and tests those files.
3. `plan` downloads them, verifies them and prints what would be published under which tag.
4. `publish` verifies them again and publishes those exact files. It installs and builds nothing.

A missing, altered or unexpected file stops the release, as does any failed or cancelled job. Runs are serialized (`concurrency: npm-publish`).

## Versions and dist-tags

| Case                                                    | Result                                   |
| ------------------------------------------------------- | ---------------------------------------- |
| Stable version, newer than `latest`                     | `latest`                                 |
| Prerelease, newer than `next` and `latest`              | `next`; `latest` is never touched        |
| Older than the tag it would take                        | Refused                                  |
| The same, with `historic`                               | `backport`; `latest` and `next` stay put |
| Version already on npm with identical content           | Skipped                                  |
| Version already on npm with other content               | Refused: release a new version           |
| Registry answers anything but success or 404            | Refused: it is not read as "absent"      |
| Build metadata (`1.0.0+x`) or a version npm would alter | Refused                                  |

Order follows SemVer. The whole plan is computed before the first upload, so one refusal publishes nothing.

If publication stops halfway, run the failed jobs again, or dispatch the same commit again: published packages are skipped and the rest are published. This relies on `pnpm pack` producing the same bytes for the same commit and tool versions; if it did not, the content check would refuse, never overwrite.

`node scripts/publish-packages.mjs --pack <dir>` followed by `--plan <dir>` shows the plan locally without publishing.

## Settings the owner must make

The workflow cannot set these:

- Environment `prd`: add yourself under **Required reviewers**. Today it only restricts the branch, so nothing asks for approval before the `publish` job.
- Keep `main` protected, with the acceptance checks required and no force pushes.
- Check the trusted publisher of each package (below).

## Trusted publishing

No npm token is stored. npm verifies the identity GitHub issues to the publishing job (`id-token: write`). Each of the eight packages needs this setting on npmjs.com, under the package's Settings > Trusted Publisher > GitHub Actions:

| Field                | Value                 |
| -------------------- | --------------------- |
| Organization or user | `sebamar88`           |
| Repository           | `Causign`             |
| Workflow filename    | `publish.yml`         |
| Environment name     | `prd`                 |
| Allowed actions      | include `npm publish` |

Fields are case sensitive and npm does not check them when saved; a mismatch appears as `ENEEDAUTH` while publishing. Without `npm publish` ticked only staged publishing is allowed and the script fails. npm documents that a new configuration expires unless it publishes successfully within two days, so create it when a release is ready. A package must already exist on npm; a new package needs its first publication by other means.

Once a publication has worked, set each package's Publishing access to require two-factor authentication and disallow tokens, delete any `NPM_TOKEN` secret and revoke the npm tokens.

Each `package.json` must name this repository in `repository`. The pinned Node 24.21.0 ships npm 11.19.0; trusted publishing needs 11.5.1 or later.
