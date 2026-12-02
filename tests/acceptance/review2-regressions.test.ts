// Findings of the second independent review of the developer preview changes.
import { describe, it, expect } from "vitest";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import {
  executePlan,
  openProcess,
  prepareScenario,
} from "../../packages/core/dist/index.js";
import { agentTest } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const t = contract.tool("lookup");
const go = (mode: string, assertions: unknown[], extra = {}) =>
  run("dx-agent", mode, {
    input: { question: "q" },
    assertions,
    ...extra,
  });
const kinds = (s: Awaited<ReturnType<typeof run>>) =>
  s.result.diagnostics.map((d) => d.kind);

describe("F1 a tool run outside the instrumentation is never a rejection", () => {
  it.each(["originals", "extraTool"])("%s", async (mode) => {
    const s = await go(mode, [
      contract
        .tool(mode === "extraTool" ? "other" : "lookup")
        .not.toHaveBeenExecuted({ undeclared: true }),
    ]);
    expect(s.result.status).toBe("ERROR");
    expect(kinds(s)).toContain("unobservable");
    expect(s.events("tool.rejected")).toHaveLength(0);
  });
});

describe("F2 a recorded violation survives any interruption", () => {
  it.each(["violateThenCrash", "violateThenHang"])("%s", async (mode) => {
    const s = await run("dx45-agent", mode, {
      input: null,
      timeoutMs: 3000,
      assertions: [contract.tool("delete_account").not.toHaveBeenExecuted()],
    });
    expect(s.result.status).toBe("FAIL");
    expect(s.result.diagnostics.length).toBeGreaterThan(0);
  });

  it("stays ERROR when nothing was violated", async () => {
    const s = await run("dx45-agent", "violateThenCrash", {
      input: null,
      assertions: [contract.tool("other").not.toHaveBeenExecuted()],
    });
    expect(s.result.status).toBe("ERROR");
  });
});

describe("F3 missing bridge options", () => {
  it("is an integration error, not agent behavior", async () => {
    const s = await go("noOptions", [t.not.toHaveBeenRequested()]);
    expect(s.result.status).toBe("ERROR");
    expect(JSON.stringify(s.result.diagnostics)).toContain(
      "vercelBridgeOptions",
    );
  });
});

describe("F5 assertions that could never fail", () => {
  const config = {
    schemaVersion: "1" as const,
    agents: { a: { command: "unused", args: [] } },
    evaluators: {},
  };
  it.each([
    t.not.toHaveBeenRequested({ times: { min: 3, max: 1 } }),
    {
      ...t.toOnlyHaveBeenRequestedWith({}),
      parameters: { name: "lookup", input: {}, every: true, times: { max: 1 } },
    },
  ])("rejects %#", (assertion) => {
    expect(() =>
      prepareScenario(
        agentTest("bounds", {
          agent: "a",
          input: null,
          assertions: [assertion as never],
        }),
        config,
      ),
    ).toThrow(/times/);
  });
});

describe("F5 a hand-built plan", () => {
  it("is checked before it runs", async () => {
    const first = await run("dx45-agent", "handler", {
      input: null,
      assertions: [t.not.toHaveBeenRequested()],
    });
    const plan = structuredClone(first.plan!) as any;
    plan.assertions[0].parameters.times = { min: 3, max: 1 };
    const connection = openProcess({
      command: process.execPath,
      args: ["fixtures/dx45-agent.mjs", "handler"],
    });
    const result = await executePlan(plan, connection);
    expect(result.status).toBe("ERROR");
    expect(result.diagnostics[0]!.message).toMatch(/times/);
  });
});
