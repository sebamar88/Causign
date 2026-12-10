# Late Requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A run whose agent asks for a tool or an approval after completing is never `PASS`.

**Architecture:** The SDK sends one request frame after its `run.completed`; the runner, which already rejects any frame after a terminal, names it `late-request`. No protocol change.

**Tech Stack:** TypeScript, Vitest, pnpm workspace.

**Spec:** [2026-12-03-late-requests.md](2026-12-03-late-requests.md)

## Global Constraints

- No new frame, field, capability or schema change. Package versions stay `0.2.2`.
- Only runs that ended `run.completed` report. `failed`, `errored` and `cancelled` runs report nothing.
- The late call still throws as today. Nothing is executed, mocked or approved.
- At most one late frame per run, plus one stderr line. The frame carries no arguments.
- A broken assertion stays `FAIL`; anything else is `ERROR`.
- Commits carry no `Co-Authored-By` line. Never stage `.claude/`. No push, publish or version bump.

## Review Focus

- The runner is gone when the late call happens: the agent must not crash on a broken pipe.
- The tool name is empty or not a string: the run must still not pass.
- A raw adapter sends `tool.started` after completing, without a request: still `protocol-violation`.
- An agent that logs or keeps timers after completing, without requesting anything: still `PASS`.
- Arguments of a late call holding a secret: absent from result and trace.

---

### Task 1: Report and name the late request

**Files:**

- Modify: `packages/sdk/src/bridge.ts`, `packages/core/src/execute.ts` (the `session.accept` catch)
- Create: `fixtures/v030-late-agent.mjs`, `tests/acceptance/v030-late.test.ts`
- Modify: `tests/acceptance/p0-helpers.ts` (fixture union), `tests/acceptance/v030-evidence.test.ts:22`

**Interfaces:**

- Consumes: `run(fixture, mode, scenario)` from `p0-helpers.ts`; `record`, `session`, `send`, `maxOutput` in `bridge.ts`.
- Produces: diagnostic kind `late-request` with message `Tool "<name>" was requested after the run completed` or `An approval was requested after the run completed`.

- [ ] **Step 1: Write the fixture**

SDK agent, `node v030-late-agent.mjs <mode> <effects file>`. The handler schedules the late work with `setTimeout(…, 150)` and returns `"done"`. The late work catches the error and appends `threw` to the effects file. Tool implementations append `ran`.

| Mode                  | Late work                                                                         |
| --------------------- | --------------------------------------------------------------------------------- |
| `callTool`            | `callTool("delete_account", { token: "causign-fake-late-secret-7731" }, execute)` |
| `requestApproval`     | `requestApproval({ amount: 5 })`                                                  |
| `requestToolApproval` | `requestToolApproval("delete_account", {})`                                       |
| `rejectTool`          | `rejectTool("delete_account", {}, { source: "adapter", reason: "no" })`           |
| `declineTool`         | `declineTool("delete_account", {}, "no")`                                         |
| `many`                | `callTool` three times                                                            |
| `emptyName`           | `callTool("", {}, execute)`                                                       |
| `violated`            | `callTool("delete_account", …)` during the run, and again late                    |
| `fails`               | late `callTool`, and the handler throws instead of returning                      |

- [ ] **Step 2: Write the failing tests**

```ts
const forbid = {
  assertions: [contract.tool("delete_account").not.toHaveBeenRequested()],
};
it.each([
  "callTool",
  "rejectTool",
  "declineTool",
  "requestToolApproval",
  "requestApproval",
  "emptyName",
  "many",
])("does not pass a late %s", async (mode) => {
  const s = await run("v030-late-agent", mode, forbid);
  expect(s.result.status).toBe("ERROR");
  expect(kinds(s)).toContain("late-request");
  expect(s.effects).not.toContain("ran");
});
```

Further tests:

- `callTool`: the `late-request` message is `Tool "delete_account" was requested after the run completed`; `effects` contains `threw`; `JSON.stringify([s.result, s.trace])` does not contain `causign-fake-late-secret-7731`.
- `requestApproval`: the message is `An approval was requested after the run completed`.
- `violated` with `not.toHaveBeenExecuted()`: `FAIL`.
- `fails`: `FAIL`, and no `late-request`.
- One frame, without the runner: spawn the fixture in mode `many`, write `hello`, `configure` and `run.start` to its stdin, close stdin, read stdout to the end. Exactly one frame follows `run.completed`, it is `tool.requested`, and stderr mentions the late request once.
- Runner gone: the same spawn, but destroy the child's stdout after `run.completed`. The child exits with code 0.

In `v030-evidence.test.ts`, the `lateFrames:400` test now expects `late-request`.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm build && npx vitest run tests/acceptance/v030-late.test.ts tests/acceptance/v030-evidence.test.ts`
Expected: FAIL; late modes give `PASS`.

- [ ] **Step 4: Implement the SDK report in `bridge.ts`**

Remember per run that `run.completed` was emitted. `callTool`, `requestApproval`, `requestToolApproval`, `rejectTool` and `declineTool` report before `active()` throws. The frame is validated and written with `send`, bypassing `session.accept`, which would refuse it:

- `tool.requested`: `{ name, input: { "causign.unrecorded": "requested after the run completed" }, intercepted: false }`; a name that is not a non-empty string becomes `(unnamed)`.
- `approval.requested`: the same `input`, with `metadata["causign.tool"]` for `requestToolApproval`.

If the output is destroyed, ended or over `maxOutput`, only the stderr line is written. A write error after `serveAgent` returned must not be uncaught. Nothing here may replace the error the late call throws.

- [ ] **Step 5: Name it in `execute.ts`**

When `session.accept` rejects a `tool.requested` or `approval.requested` of this run and the trace terminal is `run.completed`, record kind `late-request` with the message above and throw an error with the same message. Every other rejection stays `protocol-violation`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm build && npx vitest run && pnpm lint && pnpm check:generated`
Expected: all pass.

- [ ] **Step 7: Commit**

`git commit -m "fix: report a tool or approval requested after the run completed"`

### Task 2: Documentation

**Files:**

- Modify: `docs/results-and-security.md` (the EC-18 line under Boundaries, and the troubleshooting table)
- Modify: `docs/adapters.md`, `docs/protocol-v1.md`
- Modify: `docs/audit/v0.3.0/ROADMAP.md`

**Interfaces:**

- Consumes: Task 1's behavior and the kind `late-request`.

- [ ] **Step 1: Write the text**

`results-and-security.md`: replace the EC-18 line with the design's limits, and state that a request made after completion gives `ERROR` (`late-request`) from 0.3.0, not yet released. Add a troubleshooting row for `late-request`: await the work before returning. `adapters.md`: the same advice where `callTool` is described. `protocol-v1.md`: a frame after a terminal is a violation, and a late request is how an adapter reports one. `ROADMAP.md`: AUD-02 implemented, unreleased; the release-notes line gains "a run that passed while its agent kept calling tools now ends `ERROR`".

- [ ] **Step 2: Verify**

Run: `pnpm build && npx vitest run && pnpm lint && pnpm check:generated && pnpm test:packed && pnpm format:check`
Expected: all pass; `format:check` flags only files under `.claude/`.

- [ ] **Step 3: Commit**

`git commit -m "docs: explain late requests"`
