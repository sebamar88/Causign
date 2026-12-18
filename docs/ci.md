# Continuous integration

## Consumer application

Install CLI/SDK through your distribution, commit the lockfile, and add:

```json
{ "scripts": { "test:agents": "causign run --output-dir .causign/results" } }
```

```yaml
name: Agent tests
on: [push, pull_request]
jobs:
  agents:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 11.25.0
      - uses: actions/setup-node@v4
        with:
          node-version: 24.21.0
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm test:agents
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: causign-results
          path: .causign/results/
          include-hidden-files: true
          if-no-files-found: ignore
```

Tarball consumers must supply archives at their dependency paths before install;
this example does not assume npm publication. Add application build before tests
when required. Python agents need their runtime installed. Repository fixtures
use `CAUSIGN_PYTHON` from `setup-python`'s executable output.

Preserve exit codes: do not use `continue-on-error` or mask failures. Upload
evidence even on failure. Deterministic fixtures need no provider credentials;
live scenarios require explicit provider environment configuration.

## Repository release acceptance

The [actual workflow](../.github/workflows/ci.yml) covers:

| Runner             | Architecture | Node        |
| ------------------ | ------------ | ----------- |
| `ubuntu-24.04`     | x64          | 24.21.0, 22 |
| `windows-latest`   | x64          | 24.21.0, 22 |
| `macos-15`         | ARM64        | 24.21.0     |
| `ubuntu-24.04-arm` | ARM64        | 24.21.0     |

It runs on pull requests and on `main`. Pull requests limited to documentation
(Markdown and the listed documentation images) check changed Markdown formatting
without building packages or running the test matrices. Mixed changes and
pushes to `main` still run full acceptance. The [publish workflow](npm-publishing.md),
started by hand, always calls full acceptance and publishes only if it succeeds.

A separate job runs the Vercel adapter and acceptance tests against the floor
and the newest release of the supported `ai` range.

Each job verifies Node architecture and runs frozen install, generated contracts,
lint, typecheck, build, coverage and packed acceptance, with separate artifacts.

A `pack` job builds the eight tarballs once. Packed acceptance on every runner
verifies them against the manifest, installs them in a fresh consumer and runs
every example there; run locally, it packs its own. It resolves a
lockfile and fetches dependencies online, then installs offline with the frozen
lockfile. Seven installed-CLI scenarios cover five domains, Python and deterministic
Vercel integration. No publication occurs. Green jobs verify that commit on
those runners, not arbitrary providers/frameworks or every OS version.
