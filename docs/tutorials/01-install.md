# Install Causign

## Goal

A working `causign` command, either the published release or this repository's version.

## Prerequisites

Node.js 22 or newer. Building from source also needs pnpm 11.25.0.

## Install the published release

Causign **0.3.0** is available on npm.

```sh
npm init -y
npm pkg set type=module
npm install --save-dev @causign/cli@0.3.0 @causign/sdk@0.3.0
npx causign --version
```

With pnpm:

```sh
pnpm init
pnpm add -D @causign/cli@0.3.0 @causign/sdk@0.3.0
pnpm exec causign --version
```

Add `@causign/adapter-vercel@0.3.0` and `ai` to test a Vercel AI SDK agent.

## Build this version

Build from source to work on Causign itself or try changes that are not on npm.

```sh
git clone https://github.com/sebamar88/Causign.git causign
cd causign
pnpm install --frozen-lockfile
pnpm build
node packages/cli/dist/bin.js --version
```

To use that build in another project, pack the packages and install the archives; [getting started](../getting-started.md#local-package-installation) has the full recipe.

## Expected output

The commands above print `0.3.0`. Use `causign --help` to see the available commands.

## Common errors

| Message                                        | Cause and fix                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `ERR_PNPM_IGNORED_BUILDS` naming `esbuild`     | Add `allowBuilds: { esbuild: false }` to `pnpm-workspace.yaml` and install again |
| `Cannot use import statement outside a module` | Set `"type": "module"` in `package.json`                                         |

## Next steps

[Run your first test](02-first-test.md).
