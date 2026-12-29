# Examples

Every folder is a complete project with fake tools: nothing is refunded, deployed or deleted, and no model provider is called. The tests run each one.

```sh
pnpm install --frozen-lockfile && pnpm build
cd examples/coding
node ../../packages/cli/dist/bin.js run
```

Outside the repository, copy a folder into a project with the packages [installed](../docs/tutorials/01-install.md) and run `npx causign run`.

| Folder                                     | Shows                                                                   | Works with npm 0.2.2         |
| ------------------------------------------ | ----------------------------------------------------------------------- | ---------------------------- |
| [typescript](typescript)                   | A TypeScript agent with one tool (Node 22.18 or newer)                  | yes                          |
| [python](python)                           | An adapter for a Python system, standard library only                   | yes                          |
| [vercel-existing](vercel-existing)         | An existing AI SDK application, unchanged                               | yes                          |
| [vercel](vercel)                           | The `createVercelAdapter` quickstart with a mocked tool                 | yes                          |
| [support](support)                         | Refund intent, approval binding, unauthorized tools and execution order | no                           |
| [coding](coding)                           | Read, write, mocked command, blocked deletion                           | yes                          |
| [devops](devops)                           | Approval before deploy, blocked deploy, provider outage                 | no                           |
| [rag](rag)                                 | Retrieval and a deterministic citation evaluator                        | yes                          |
| [record-replay](record-replay)             | Record, replay and a changed request                                    | run only; replay needs 0.3.0 |
| [coordinator](coordinator)                 | Concurrent tool calls in one run                                        | yes                          |
| [marketing-analytics](marketing-analytics) | A study with a local model; opt-in, needs Ollama                        | see its README               |

`support/violations.causign.ts` is meant to fail: running `causign run` in `support` exits 1. Run `refunds.causign.ts` and `support.causign.ts` for the passing contracts.

The adversarial support suite checks missing, rejected and reused approvals, a refund for the wrong customer at the correct amount, changed arguments after approval, refund before lookup, and an unauthorized customer export. Each scenario returns the same successful reply. The acceptance tests verify which assertions pass and fail, and exercise model replay with an unchanged request, a changed request and an edited recording.

`support/agent.mjs` and `support/scenario.mjs` use `requestApproval`, which is not tied to an action. `refunds-agent.mjs` uses approval binding.
