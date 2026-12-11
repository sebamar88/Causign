# Contributing

Node.js 22 or newer, pnpm 11.25.0 and Python 3.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm check:generated
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm test:packed
```

- Fix a bug with a test that fails first.
- Keep request, authorization and execution as separate facts, and never infer evidence the adapter did not report.
- Documentation blocks marked `<!-- file: path -->` must equal that file; `pnpm test` checks it, and that links resolve.
- In a pull request, say what behaviour changes, how you checked it and what it breaks.

Details: [development and distribution](docs/development.md).
