# Approval binding implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scenario can require that every execution of a tool used its own prior approval.

**Architecture:** The link travels in the existing `metadata` objects, gated by a new capability, so no wire schema changes. The verdict is computed in `core` from the recorded trace. The SDK only records the link.

**Tech Stack:** TypeScript, pnpm workspace, Vitest, JSON Schema with generated types.

**Spec:** [2026-12-03-approval-binding.md](2026-12-03-approval-binding.md)

## Global Constraints

- Assertion type `tool.approvedBeforeExecution`, parameters `{ name }`, never negated.
- Capability `observe.approvalBinding`. The assertion requires it plus `observe.approvals`, `observe.toolRequests`, `observe.toolExecution`, `observe.toolResults`.
- Metadata keys: `causign.tool` on `approval.requested`, `causign.approval` (the approval's `operationId`) on `tool.requested`, `causign.version` on plans, traces and results.
- No change to `protocol.schema.json`. `schemaVersion` stays `"1"`, protocol stays `causign/1`.
- `requestApproval(input)` and the three `expect.approval()` matchers keep their behavior.
- The SDK never blocks an execution because of its approval.
- Every task starts with a failing test. Package versions stay `0.2.2`.
- Branch `feat/approval-binding`. One commit per task, no `Co-Authored-By` line. No push or pull request without the owner's approval.
- End-to-end tests run real child processes against built packages: `pnpm build` before `npx vitest run`.

## Review Focus

- One approval handed to two concurrent calls: exactly that reuse is `FAIL` (Task 3).
- An agent that catches the error from a foreign approval object: the run is still `ERROR` (Task 3).
- A link that points at a tool operation instead of an approval: `FAIL` (Task 2).
- A mock that returns an error, called without approval: it counts as an execution (Task 2).
- A violation observed before the run crashes: stays `FAIL`, not `ERROR` (Task 2).

---

### Task 1: Version rule and version stamp (V3-08)

**Files:**

- Create: `packages/protocol/src/version.ts`
- Modify: `packages/protocol/src/index.ts`, `packages/core/src/compile.ts` (plan), `packages/core/src/trace.ts` (trace), `packages/core/src/execute.ts` (both public entry points), `scripts/publish-workflow.test.mjs`, `docs/protocol-v1.md`, `docs/results-and-security.md`
- Test: `tests/acceptance/v030-version.test.ts`, `scripts/publish-workflow.test.mjs`

**Interfaces:**

- Produces: `export const causignVersion: string` from `@causign/protocol`.

- [ ] **Step 1: Write the failing tests**

```ts
const done = { assertions: [contract.output().toEqual("done")] };

it("records the producing version in plan, trace and result", async () => {
  const s = await run("v030-agent", "done", done);
  for (const artifact of [s.plan, s.trace, s.result])
    expect(artifact?.metadata?.["causign.version"]).toBe(causignVersion);
});

it("records it on a result that never reached a run", async () => {
  const s = await run("v030-agent", "done", { ...done, skipReason: "later" });
  expect(s.result.metadata?.["causign.version"]).toBe(causignVersion);
});
```

In `publish-workflow.test.mjs`, add `packages/protocol/src/version.ts` to the announced-version files and widen the pattern to `/[Vv]ersion(?::| \?\?| =) "(\d+\.\d+\.\d+)"/g`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm build && npx vitest run tests/acceptance/v030-version.test.ts scripts/publish-workflow.test.mjs`
Expected: FAIL, `causignVersion` is not exported and `version.ts` does not exist.

- [ ] **Step 3: Implement**

Add the constant. `negotiateScenario` sets it on the plan, `TraceCollector` on the trace, `runScenario` and `executePlan` on the returned result. Existing metadata keys are kept. A replayed plan keeps its own value; its result and trace carry the running version.

- [ ] **Step 4: Document the rule**

Add a "Version rule" section to `docs/protocol-v1.md` with the five bullets of the spec, and name `causign.version` in `docs/results-and-security.md`.

- [ ] **Step 5: Verify and commit**

Run: `pnpm build && npx vitest run && pnpm lint && pnpm check:generated`
Expected: all pass.

```bash
git add packages scripts tests docs/protocol-v1.md docs/results-and-security.md
git commit -m "feat: record the producing version and state the version rule"
```

### Task 2: The assertion, judged from the trace

**Files:**

- Create: `packages/core/src/assertions/approved.ts`, `fixtures/v030-approval-agent.mjs` (raw JSONL), `tests/acceptance/v030-approval.test.ts`
- Modify: `packages/protocol/schemas/scenario.schema.json`, `packages/protocol/src/generated.ts` (via `node scripts/generate-types.mjs`), `packages/sdk/src/dsl.ts`, `packages/core/src/compile.ts`, `packages/core/src/assertions/evaluate.ts`, `packages/core/src/assertions/tools.ts` (exclude the new type), `tests/acceptance/p0-helpers.ts`

**Interfaces:**

- Produces: `expect.tool(name).toHaveBeenApprovedBeforeExecution()`; `evaluateApproved(assertion, events: ProtocolMessage[], complete: boolean): ToolVerdict`.

The fixture declares all capabilities of the global constraints plus `control.approvals`, `intercept.tools` and `declare.tools` for `transfer` and `read`. Each mode is one conversation; arguments are `{ amount: 5 }` unless stated:

| Mode          | Behavior                                                                   |
| ------------- | -------------------------------------------------------------------------- |
| `linked`      | approval for `transfer`, completed, then a linked, started, completed call |
| `unlinked`    | approval, then a call without `causign.approval`                           |
| `otherTool`   | approval names `read`, the `transfer` call links to it                     |
| `changed`     | approved `{ amount: 5 }`, executed `{ amount: 500 }`                       |
| `after`       | linked call executes before the approval is requested and completed        |
| `rejected`    | decision `reject`, then a linked execution                                 |
| `reused`      | two executions linked to one approval                                      |
| `missing`     | links to an operation ID that does not exist                               |
| `toolLink`    | links to a tool operation                                                  |
| `never`       | approval only, no call                                                     |
| `unrecorded`  | both inputs are `{ "causign.unrecorded": "too large" }`                    |
| `mockError`   | unlinked call that a mock completes with `tool.failed`                     |
| `thenCrash`   | unlinked execution, then the process exits without a terminal              |
| `unsupported` | like `linked`, without `observe.approvalBinding`                           |

- [ ] **Step 1: Write the failing tests**

```ts
const approved = (mode: string, extra: object = {}) =>
  run("v030-approval-agent", mode, {
    approvalDecisions: [{ decision: mode === "rejected" ? "reject" : "grant" }],
    assertions: [contract.tool("transfer").toHaveBeenApprovedBeforeExecution()],
    ...extra,
  });

it("passes a call that used its own approval", async () => {
  expect((await approved("linked")).result.status).toBe("PASS");
});

it.each([
  ["unlinked", "has no approval"],
  ["missing", "does not exist"],
  ["toolLink", "does not exist"],
  ["otherTool", "another tool"],
  ["changed", "other arguments"],
  ["after", "not granted before"],
  ["rejected", "not granted before"],
  ["reused", "already used"],
  ["never", "never executed"],
])("fails %s", async (mode, why) => {
  const { result } = await approved(mode);
  expect(result.status).toBe("FAIL");
  expect(result.assertions[0]!.reason).toContain(why);
});

it("counts a mock that errored as an execution", async () => {
  const s = await approved("mockError", {
    mocks: { transfer: { error: { message: "down" } } },
  });
  expect(s.result.status).toBe("FAIL");
});

it("never passes on arguments that were not recorded", async () => {
  const { result } = await approved("unrecorded");
  expect(result.status).toBe("ERROR");
  expect(result.assertions[0]!.reason).toContain("not recorded");
});

it("keeps a violation when the run then crashes", async () => {
  expect((await approved("thenCrash")).result.status).toBe("FAIL");
});

it("is INCOMPATIBLE with an adapter that cannot link", async () => {
  const { result } = await approved("unsupported");
  expect(result.status).toBe("INCOMPATIBLE");
  expect(result.missingCapabilities).toContain("observe.approvalBinding");
});

it("gives a replayed plan the same verdict", async () => {
  const { plan } = await approved("changed");
  const agent = {
    command: process.execPath,
    args: [resolve("fixtures/v030-approval-agent.mjs"), "changed"],
  };
  expect((await executePlan(plan!, openProcess(agent))).status).toBe("FAIL");
});

it("cannot be negated", () => {
  expect(() =>
    contract.tool("transfer").not.toHaveBeenApprovedBeforeExecution(),
  ).toThrow("cannot be negated");
});
```

`p0-helpers.ts`: add `"v030-approval-agent"` to the fixture union.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm build && npx vitest run tests/acceptance/v030-approval.test.ts`
Expected: FAIL, the matcher is not a function.

- [ ] **Step 3: Add the type and the matcher**

Schema: a new member of the assertion union shaped like `tool.blocked`, with `parameters` `{ name }` only and `negated: { "const": false }`. Regenerate types. Add the requirements to the three requirement maps (`dsl.ts`, `compile.ts`, `evaluate.ts`).

- [ ] **Step 4: Implement `evaluateApproved`**

The algorithm, in receive order:

1. Executions are tool operations with `tool.started`, or with `tool.completed` or `tool.failed` and `execution: "mock"`, whose name matches.
2. For each, check in this order: link present; it names an operation with `approval.requested`; its `causign.tool` equals the name; no earlier execution consumed it; an `approval.completed` with `grant` precedes the `tool.requested`; inputs structurally equal.
3. An input with `causign.unrecorded` on either side makes that execution unverifiable, not broken.
4. Any broken execution: `holds: false`, with both operations in `matches`. Else any unverifiable: throw, so the result is `ERROR`. Else incomplete trace: `holds: undefined`. Else `holds` is true when there was an execution, false with "never executed".

- [ ] **Step 5: Verify and commit**

Run: `pnpm build && npx vitest run && pnpm lint && pnpm check:generated`
Expected: all pass.

```bash
git add packages fixtures tests
git commit -m "feat: assert that a tool ran with its own approval"
```

### Task 3: SDK API

**Files:**

- Create: `fixtures/v030-binding-agent.mjs` (uses `serveAgent`)
- Modify: `packages/sdk/src/instrument.ts`, `packages/sdk/src/bridge.ts`, `packages/sdk/src/index.ts`, `tests/acceptance/p0-helpers.ts`
- Test: `tests/acceptance/v030-approval.test.ts`

**Interfaces:**

- Consumes: the matcher of Task 2.
- Produces:

```ts
export interface ToolApproval { readonly decision: "grant" | "reject" }
// AgentContext
requestToolApproval(name: string, input: JsonValue): Promise<ToolApproval>;
callTool(name: string, input: JsonValue, execute: () => Promise<JsonValue>,
  options?: { approval?: ToolApproval }): Promise<JsonValue>;
```

Fixture modes, for tool `transfer` with `{ amount: 5 }`: `good` (ask, execute if granted), `ignoresRejection` (execute whatever the decision), `shared` (two concurrent calls with one approval), `each` (two concurrent calls, each with its own), `foreign` (passes `{ decision: "grant" }` it built itself, catches the error, returns normally).

- [ ] **Step 1: Write the failing tests**

```ts
const sdk = (mode: string, decision: "grant" | "reject" = "grant") =>
  run("v030-binding-agent", mode, {
    approvalDecisions: [{ decision }],
    assertions: [contract.tool("transfer").toHaveBeenApprovedBeforeExecution()],
  });

it.each(["good", "each"])("passes %s", async (mode) => {
  expect((await sdk(mode)).result.status).toBe("PASS");
});

it("records, without blocking, an execution after a rejection", async () => {
  const s = await sdk("ignoresRejection", "reject");
  expect(s.events("tool.started")).toHaveLength(1);
  expect(s.result.status).toBe("FAIL");
});

it("fails one approval shared by two concurrent calls", async () => {
  const { result } = await sdk("shared");
  expect(result.status).toBe("FAIL");
  expect(result.assertions[0]!.reason).toContain("already used");
});

it("ends the run for an approval it did not issue, even if caught", async () => {
  const s = await sdk("foreign");
  expect(s.result.status).toBe("ERROR");
  expect(s.events("tool.started")).toHaveLength(0);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm build && npx vitest run tests/acceptance/v030-approval.test.ts`
Expected: the new tests FAIL, `requestToolApproval` is not a function.

- [ ] **Step 3: Implement**

Share the body of `requestApproval` with the new method; it differs only in the `metadata` and in recording `record(input)`. Keep a per-run `WeakMap<ToolApproval, string>` from the returned frozen object to its `operationId`. `callTool` looks the handle up before announcing; an unknown one ends the run with code `unobservable`, like `needs`. Advertise `observe.approvalBinding` unless `observeApprovals === false`. Fix any other `AgentContext` implementation that `tsc` reports.

- [ ] **Step 4: Verify and commit**

Run: `pnpm build && npx vitest run && pnpm lint && pnpm check:generated && pnpm test:packed`
Expected: all pass.

```bash
git add packages fixtures tests
git commit -m "feat(sdk): bind a tool call to its approval"
```

### Task 4: Report wording and documentation

**Files:**

- Modify: `packages/cli/src/report/explain.ts`, `docs/scenarios.md`, `docs/adapters.md`, `docs/protocol-v1.md`, `README.md`, `packages/sdk/README.md`, `packages/cli/README.md`, `docs/audit/v0.3.0/ROADMAP.md`
- Test: next to the existing tests of `explainAssertion`

- [ ] **Step 1: Write the failing test**

For a result whose assertion has definition type `tool.approvedBeforeExecution` and status `FAIL`, `explainAssertion(details, 0).guidance` contains `"requestToolApproval"`.

- [ ] **Step 2: Run it and see it fail**, then add that guidance branch and run it again.

- [ ] **Step 3: Update the documentation**

- `scenarios.md`: add the matcher to the table and replace the "Not in this version" paragraph with its rules and the limits of the spec.
- `adapters.md` and the SDK README: the two-step example from the spec.
- `protocol-v1.md`: the two metadata keys and the capability, for adapters in other languages.
- `README.md` and the CLI README: the claim about approvals names the new matcher.
- `ROADMAP.md`: AUD-01 and V3-08 implemented, unreleased.

- [ ] **Step 4: Verify and commit**

Run: `pnpm build && npx vitest run && pnpm lint && pnpm check:generated && pnpm test:packed && pnpm format:check`
Expected: all pass; `format:check` reports only files under the untracked `.claude/`.

```bash
git add packages docs README.md
git commit -m "docs: explain approval binding"
```
