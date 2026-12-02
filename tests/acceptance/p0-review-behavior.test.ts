// Cases found by the independent review of EC-01, EC-13 and EC-16.
import { describe, it, expect, vi } from "vitest";
import { resolve } from "node:path";
import { MockLanguageModelV4 } from "ai/test";
import {
  executePlan,
  openProcess,
  runScenario,
} from "../../packages/core/dist/index.js";
import { createVercelAdapter } from "../../packages/adapter-vercel/dist/index.js";
import {
  agentTest as defineTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";
import { asserting } from "../neutral.js";
const agentTest = asserting(defineTest);

const forbid = {
  assertions: [contract.tool("delete_account").not.toHaveBeenRequested()],
};

describe("EC-16 review findings", () => {
  it.each(["duplicateId", "duplicateIdSameName", "emptyId"])(
    "%s: ambiguous call identity is never a PASS",
    async (mode) => {
      const s = await run("p0-vercel-agent", mode, forbid);
      expect(s.result.status).toBe("ERROR");
      expect(s.result.assertions[0].status).toBe("NOT_EVALUATED");
    },
  );

  it("an oversized tool name cannot hide the other requests", async () => {
    const s = await run("p0-vercel-agent", "hugeName", forbid);
    expect(s.result.status).toBe("FAIL");
    expect(s.events("tool.requested")).toHaveLength(2);
    expect(s.events("tool.requested")[0].payload.name.length).toBeLessThan(600);
  });

  // The AI SDK swallows exceptions thrown by onStepEnd and similar callbacks.
  const context = (overrides: Record<string, unknown>) => ({
    signal: new AbortController().signal,
    diagnostic() {},
    message() {},
    modelStarted: () => "m",
    modelCompleted() {},
    modelFailed() {},
    reportUsage() {},
    callTool: async (_n: string, _i: unknown, execute: () => unknown) =>
      execute(),
    ...overrides,
  });
  const model = () => {
    let step = 0;
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    };
    return new MockLanguageModelV4({
      doGenerate: async () =>
        (step++ === 0
          ? {
              content: [
                {
                  type: "tool-call",
                  toolCallId: "1",
                  toolName: "drop_database",
                  input: "{}",
                },
              ],
              finishReason: { unified: "tool-calls", raw: "tool-calls" },
              usage,
              warnings: [],
            }
          : {
              content: [{ type: "text", text: "done" }],
              finishReason: { unified: "stop", raw: "stop" },
              usage,
              warnings: [],
            }) as never,
    });
  };

  it("ends the run when a rejected request cannot be recorded", async () => {
    const unobservable = vi.fn((reason: string): never => {
      throw new Error(reason);
    });
    const handler = createVercelAdapter({ model: model() });
    await expect(
      handler(
        { prompt: "go" },
        context({
          declineTool: () => {
            throw new Error("output buffer full");
          },
          unobservable,
        }) as never,
      ),
    ).rejects.toThrow();
    expect(unobservable).toHaveBeenCalledWith(
      expect.stringContaining("could not be recorded"),
    );
  });

  it("refuses to run with an SDK that cannot record rejected requests", async () => {
    const used = model();
    await expect(
      createVercelAdapter({ model: used })(
        { prompt: "go" },
        context({}) as never,
      ),
    ).rejects.toThrow(/@causign\/sdk/);
    expect(used.doGenerateCalls).toHaveLength(0);
  });
});

describe("EC-01 review findings", () => {
  it("does not replay a mocked plan that carries no unmocked-tool policy", async () => {
    const agent = {
      command: process.execPath,
      args: [resolve("fixtures/p0-agent.mjs"), "mistyped"],
    };
    let plan: any;
    await runScenario(
      agentTest("replay", {
        agent: "a",
        input: null,
        mocks: { refundPayment: { result: 1 } },
      }),
      { schemaVersion: "1", agents: { a: agent }, evaluators: {} },
      { onPlan: (value) => void (plan = value) },
    );
    delete plan.unmockedTools;
    plan.requirements = plan.requirements.filter(
      (r: string) => r !== "intercept.all",
    );
    const result = await executePlan(plan, openProcess(agent));
    expect(result.status).toBe("ERROR");
    expect(result.diagnostics[0].message).toContain("unmockedTools");
  });
});

describe("EC-13 review findings", () => {
  it("rethrows the original error even if reading it fails", async () => {
    const s = await run("p0-agent", "hostileError");
    expect(s.events("run.completed")[0].payload.output).toBe("same-error");
    expect(s.result.status).toBe("PASS");
  });

  it.each(["hugeBuffer", "hugeArray"])(
    "%s: skips oversized evidence without walking all of it",
    async (mode) => {
      const s = await run("p0-agent", mode);
      const output = s.events("run.completed")[0].payload.output;
      expect(output.result).toBe("same-value");
      // Recording used to take seconds for these.
      expect(output.milliseconds).toBeLessThan(250);
      expect(s.events("tool.completed")[0].payload.output).toEqual({
        "causign.unrecorded": expect.any(String),
      });
    },
    30000,
  );
});
