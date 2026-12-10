# Install Causign

## Goal

A working `causign` command, either the published release or this repository's version.

## Prerequisites

Node.js 22 or newer. Building from source also needs pnpm 11.25.0.

## Install the published release

The latest release on npm is **0.2.2**.

```sh
npm init -y
npm pkg set type=module
npm install --save-dev @causign/cli@0.2.2 @causign/sdk@0.2.2
npx causign --help
```

With pnpm:

```sh
pnpm init
pnpm add -D @causign/cli@0.2.2 @causign/sdk@0.2.2
pnpm exec causign --help
```

Add `@causign/adapter-vercel@0.2.2` and `ai` to test a Vercel AI SDK agent.

## Build this version

0.3.0 is **not published**. It adds approval binding, model record and replay and expected provider failures. Until it is merged it lives on the `release/v0.3.0` branch.

```sh
git clone https://github.com/sebamar88/Causign.git causign
cd causign
git checkout release/v0.3.0
pnpm install --frozen-lockfile
pnpm build
node packages/cli/dist/bin.js --version
```

To use that build in another project, pack the packages and install the archives; [getting started](../getting-started.md#local-package-installation) has the full recipe.

## Expected output

`causign --help` or any unknown option prints the usage line. `--version` exists from 0.3.0 and prints the package version.

## Common errors

| Message                                        | Cause and fix                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `ERR_PNPM_IGNORED_BUILDS` naming `esbuild`     | Add `allowBuilds: { esbuild: false }` to `pnpm-workspace.yaml` and install again |
| `Cannot use import statement outside a module` | Set `"type": "module"` in `package.json`                                         |

## Next steps

[Run your first test](02-first-test.md).
