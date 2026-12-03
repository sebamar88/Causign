// A tool call passes only with its own, earlier, granted approval.
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { executePlan, openProcess } from "../../packages/core/dist/index.js";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

describe("AUD-01 approvals bound to one tool call", () => {
  const approved = (mode: string, extra: object = {}) =>
    run("v030-approval-agent", mode, {
      approvalDecisions: [
        { decision: mode === "rejected" ? "reject" : "grant" },
      ],
      assertions: [
        contract.tool("transfer").toHaveBeenApprovedBeforeExecution(),
      ],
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

  it("passes a mocked call that used its own approval", async () => {
    const s = await approved("linked", {
      mocks: { transfer: { result: 1 } },
    });
    expect(s.result.status).toBe("PASS");
    expect(s.events("tool.started")).toHaveLength(0);
    expect(s.events("tool.completed")).toMatchObject([
      { payload: { execution: "mock", output: 1 } },
    ]);
  });

  it("counts a mock that errored as an execution", async () => {
    const s = await approved("mockError", {
      mocks: { transfer: { error: { message: "down" } } },
    });
    expect(s.result.status).toBe("FAIL");
    expect(s.result.assertions[0]!.reason).toContain("has no approval");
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
});

describe("AUD-01 scenarios without the binding assertion replay as before", () => {
  const executed =
    (fixture: "v030-approval-agent" | "v030-binding-agent") => (mode: string) =>
      run(fixture, mode, {
        approvalDecisions: [{ decision: "grant" }],
        assertions: [contract.tool("transfer").toHaveBeenExecuted()],
      });
  const replay = (plan: unknown, mode: string) =>
    executePlan(
      plan as never,
      openProcess({
        command: process.execPath,
        args: [resolve("fixtures/v030-approval-agent.mjs"), mode],
      }),
    );

  it("leaves the capability out of a plan that does not need it", async () => {
    const { plan, result } = await executed("v030-binding-agent")("good");
    expect(result.status).toBe("PASS");
    expect(plan!.capabilities).not.toContain("observe.approvalBinding");
  });

  it.each([
    ["linked", "unsupported"],
    ["unsupported", "linked"],
  ])("replays a plan from %s against %s", async (recorded, replayed) => {
    const { plan, result } = await executed("v030-approval-agent")(recorded);
    expect(result.status).toBe("PASS");
    expect((await replay(plan, replayed)).status).toBe("PASS");
  });

  it("keeps the capability in a plan with the binding assertion", async () => {
    const { plan, result } = await run("v030-binding-agent", "good", {
      approvalDecisions: [{ decision: "grant" }],
      assertions: [
        contract.tool("transfer").toHaveBeenApprovedBeforeExecution(),
      ],
    });
    expect(result.status).toBe("PASS");
    expect(plan!.capabilities).toContain("observe.approvalBinding");
  });
});

describe("AUD-01 the SDK binds a tool call to its approval", () => {
  const sdk = (mode: string, decision: "grant" | "reject" = "grant") =>
    run("v030-binding-agent", mode, {
      approvalDecisions: [{ decision }],
      assertions: [
        contract.tool("transfer").toHaveBeenApprovedBeforeExecution(),
      ],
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
});
