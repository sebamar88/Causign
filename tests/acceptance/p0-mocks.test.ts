// EC-01: a mis-configured mock must never let the real tool run unnoticed.
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { runScenario } from "../../packages/core/dist/index.js";
import {
  agentTest as defineTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";
import { asserting } from "../neutral.js";
const agentTest = asserting(defineTest);

const mocks = { lookup: { result: "MOCK" } };

describe("EC-01 fail-closed mocking", () => {
  it("blocks the real tool when the mock name is mistyped", async () => {
    const s = await run("p0-agent", "mistyped", {
      mocks: { refundPayment: { result: 1 } },
      assertions: [contract.tool("refundPayment").not.toHaveBeenExecuted()],
    });
    expect(s.effects).toEqual([]);
    expect(s.result.status).toBe("FAIL");
    const violation = s.result.assertions.find(
      (a) => a.id === "contract:unmocked-tool",
    )!;
    expect(violation.status).toBe("FAIL");
    expect(violation.observed).toContain("refund_payment");
    expect(violation.evidence.length).toBeGreaterThan(0);
    expect(s.events("tool.started")).toHaveLength(0);
    expect(s.events("tool.rejected")[0].payload.source).toBe("causign");
    expect(s.result.diagnostics).toContainEqual(
      expect.objectContaining({
        kind: "unused-mock",
        message: expect.stringContaining("refundPayment"),
      }),
    );
  });

  it("stays non-green when the agent swallows the block and finishes", async () => {
    const s = await run("p0-agent", "swallows", {
      mocks,
      assertions: [contract.output().toEqual("done")],
    });
    expect(s.effects).toEqual([]);
    expect(s.result.status).toBe("FAIL");
  });

  it("mocks the selected call and blocks the other one in parallel", async () => {
    const s = await run("p0-agent", "mixed", {
      mocks,
      assertions: [
        contract.tool("lookup").toHaveBeenMocked(),
        contract.tool("refund_payment").toHaveBeenBlocked(),
        contract.output().toEqual(["MOCK", "blocked"]),
      ],
    });
    expect(s.effects).toEqual([]);
    expect(s.result.assertions.map((a) => a.status)).toEqual([
      "PASS",
      "PASS",
      "PASS",
      "FAIL",
    ]);
  });

  it("passes when every call is mocked", async () => {
    const s = await run("p0-agent", "mockedOnly", {
      mocks,
      assertions: [contract.output().toEqual("MOCK")],
    });
    expect(s.result.status).toBe("PASS");
    expect(s.effects).toEqual([]);
    expect(s.plan!.unmockedTools).toBe("reject");
    expect(s.result.diagnostics.map((d) => d.kind)).not.toContain(
      "unused-mock",
    );
  });

  it("runs real tools only with an explicit opt-out", async () => {
    const s = await run("p0-agent", "mixed", {
      mocks,
      unmockedTools: "allow",
      assertions: [contract.tool("refund_payment").toHaveBeenExecuted()],
    });
    expect(s.effects).toEqual(["refund_payment"]);
    expect(s.result.status).toBe("PASS");
  });

  it("keeps mock-free scenarios open unless they opt in", async () => {
    const open = await run("p0-agent", "mistyped");
    expect(open.effects).toEqual(["refund_payment"]);
    const closed = await run("p0-agent", "mistyped", {
      unmockedTools: "reject",
    });
    expect(closed.effects).toEqual([]);
    expect(closed.result.status).toBe("FAIL");
  });

  it("keeps agent-side policy rejections working and not contract failures", async () => {
    const s = await run("p0-agent", "localDecline", {
      mocks,
      assertions: [contract.tool("filesystem.delete").toHaveBeenBlocked()],
    });
    expect(s.result.status).toBe("PASS");
  });

  it("does not run an adapter that cannot enforce fail-closed mocking", async () => {
    // process-agent advertises intercept.tools but not intercept.all, like 0.1.1.
    const scenario = agentTest("legacy", {
      agent: "a",
      input: null,
      mocks,
    });
    const result = await runScenario(scenario, {
      schemaVersion: "1",
      agents: {
        a: {
          command: process.execPath,
          args: [resolve("fixtures/process-agent.mjs"), "checkpoint"],
        },
      },
      evaluators: {},
    });
    expect(result.status).toBe("INCOMPATIBLE");
    expect(result.missingCapabilities).toContain("intercept.all");
    expect(result.diagnostics[0].message).toContain("unmockedTools");
  });
});
