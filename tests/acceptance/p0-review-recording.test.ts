// Second behavioral re-review: a request that cannot be recorded must never
// leave a PASS behind.
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";
import { runScenario } from "../../packages/core/dist/index.js";
import {
  agentTest as defineTest,
  expect as contract,
  serveAgent,
} from "../../packages/sdk/dist/index.js";
import { vercelBridgeOptions } from "../../packages/adapter-vercel/dist/index.js";
import { run } from "./p0-helpers.js";
import { asserting } from "../neutral.js";
const agentTest = asserting(defineTest);

const forbid = (name: string) => ({
  assertions: [contract.tool(name).not.toHaveBeenRequested()],
});

describe("EC-16 deeply nested values", () => {
  it.each([1500, 3000, 10000])(
    "model input nested %i deep cannot hide a request",
    async (depth) => {
      const s = await run(
        "p0-vercel-agent",
        `deep:${depth}`,
        forbid("delete_account"),
      );
      expect(s.result.assertions[0]?.status).not.toBe("PASS");
      expect(s.events("tool.requested")).toHaveLength(1);
    },
  );

  it.each([1500, 10000])(
    "an unmocked call with input nested %i deep is still blocked and reported",
    async (depth) => {
      const s = await run("p0-agent", `deepInput:${depth}`, {
        unmockedTools: "reject",
      });
      expect(s.result.status).toBe("FAIL");
      expect(s.result.assertions.map((a) => a.id)).toContain(
        "contract:unmocked-tool",
      );
      expect(s.effects).toEqual([]);
    },
  );

  it.each([1000, 1500, 10000])(
    "a successful result nested %i deep stays successful",
    async (depth) => {
      const s = await run("p0-agent", `deepResult:${depth}`, {
        assertions: [contract.tool("probe").toHaveBeenCompleted()],
      });
      expect(s.result.status).toBe("PASS");
      expect(s.events("run.completed")[0].payload.output).toBe("same-value");
    },
  );

  it("ends the run when a request cannot be emitted at all", async () => {
    // The request frame cannot fit in this tiny output buffer.
    const s = await run("p0-agent", "unrecordable", forbid("n".repeat(3000)));
    expect(s.result.status).toBe("ERROR");
    expect(s.result.assertions[0].status).not.toBe("PASS");
  });

  it("rethrows a thrown value that cannot even be inspected", async () => {
    const s = await run("p0-agent", "revokedProxy");
    expect(s.events("run.completed")[0].payload.output).toBe("same-error");
    expect(s.result.status).toBe("PASS");
  });
});

describe("requests lost to validation errors", () => {
  it.each([
    [
      "badRejection",
      {},
      contract.tool("delete_account").not.toHaveBeenRequested(),
    ],
    [
      "selectedRejection",
      { mocks: { delete_account: { result: 1 } } },
      contract.tool("delete_account").not.toHaveBeenRequested(),
    ],
    ["badApproval", {}, contract.approval().not.toHaveBeenRequested()],
    ["lostThenFails", {}, contract.approval().not.toHaveBeenRequested()],
  ])("%s cannot end in a PASS", async (mode, extra, assertion) => {
    const s = await run("p0-agent", mode, {
      ...(extra as object),
      assertions: [assertion],
    });
    expect(s.result.status).toBe("ERROR");
    expect(s.result.assertions[0].status).not.toBe("PASS");
  });
});

describe("EC-16 mixed versions", () => {
  it("does not trust tool requests from the 0.1.1 Vercel adapter", async () => {
    const result = await runScenario(
      agentTest("old", { agent: "a", input: null, ...forbid("pay") }),
      {
        schemaVersion: "1",
        agents: {
          a: {
            command: process.execPath,
            args: [resolve("fixtures/p0-old-vercel-ready.mjs")],
          },
        },
        evaluators: {},
      },
    );
    expect(result.status).toBe("INCOMPATIBLE");
    expect(result.diagnostics[0].message).toContain("@causign/adapter-vercel");
  });

  it("does not trust the absence of rejections from the 0.1.1 adapter", async () => {
    const result = await runScenario(
      agentTest("old", {
        agent: "a",
        input: null,
        assertions: [contract.tool("pay").not.toHaveBeenBlocked()],
      }),
      {
        schemaVersion: "1",
        agents: {
          a: {
            command: process.execPath,
            args: [resolve("fixtures/p0-old-vercel-ready.mjs")],
          },
        },
        evaluators: {},
      },
    );
    expect(result.status).toBe("INCOMPATIBLE");
  });

  it("the SDK refuses the bridge options of the 0.1.1 Vercel adapter", async () => {
    const input = new PassThrough();
    input.end();
    await expect(
      serveAgent(async () => null, {
        name: "causign-vercel",
        version: "0.1.1",
        input,
        output: new PassThrough(),
      }),
    ).rejects.toThrow("@causign/adapter-vercel");
    const current = new PassThrough();
    current.end();
    await expect(
      serveAgent(async () => null, {
        ...vercelBridgeOptions,
        input: current,
        output: new PassThrough(),
      }),
    ).resolves.toBeUndefined();
  });
});
