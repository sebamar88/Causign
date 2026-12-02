# npm publishing

The `Publish npm packages` Action runs only when started by hand: Actions > Publish npm packages > Run workflow, selecting `main` and typing `publish` in the confirmation field. A push or merge never publishes. The publishing job uses the `prd` environment, restricted to `main` and requiring a reviewer's approval. GitHub creates a missing environment without any protection, so check these rules if it is ever recreated.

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

## Releasing

Give all eight packages the same new version, including the version strings adapters announce (a test checks this). Merge into `main`, then start the workflow. It runs three stages, each only if the one before succeeded:

1. `acceptance` runs the whole [CI workflow](ci.md) on the commit being published. A failed or cancelled job, including a runner that never starts, stops the release.
2. `pack` installs, builds and packs the eight archives, without publishing rights.
3. `publish` waits for the `prd` approval, installs and builds nothing, and publishes those archives.

The publisher compares every public package's exact version with the npm registry. Existing versions are skipped; missing versions are published with npm in workspace dependency order, from archives packed with pnpm, which keeps pnpm's workspace dependency replacement. A registry error stops the job. If a package fails to publish, earlier ones remain available; fix the cause and run the workflow again. The workflow never deletes versions.

Use `node scripts/publish-packages.mjs --dry-run` to list pending packages without publishing.

The packed acceptance in CI builds its own archives from the same commit; the published ones are packed again in `pack`.
