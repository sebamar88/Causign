import { describe, expect, it } from "vitest";
import { run } from "./p0-helpers.js";
import { resolve } from "node:path";
import { buildId, runScenario } from "../../packages/core/dist/index.js";
import {
  agentTest,
  expect as contract,
} from "../../packages/sdk/dist/index.js";

// Fixed arguments: the shared helper adds a fresh temporary path to each run.
const identity = async (
  scenario: Record<string, unknown> = {},
  env?: Record<string, string>,
) => {
  let plan: any;
  const result = await runScenario(
    agentTest("identity", {
      agent: "a",
      input: { prompt: "go" },
      assertions: [contract.output().toEqual("done")],
      ...scenario,
    }),
    {
      schemaVersion: "1",
      agents: {
        a: {
          command: process.execPath,
          args: [resolve("fixtures/v030-agent.mjs"), "done"],
          ...(env ? { env } : {}),
        },
      },
      evaluators: {},
    },
    { onPlan: (value) => void (plan = value) },
  );
  return { plan: plan.metadata, result: result.metadata! };
};

describe("build and run identity", () => {
  it("records what ran in the plan and the result", async () => {
    const { plan, result } = await identity();
    expect(buildId()).toMatch(/^sha256:[0-9a-f]{64}$/);
    for (const metadata of [plan, result]) {
      expect(metadata["causign.build"]).toBe(buildId());
      expect(metadata["causign.adapter"]).toEqual({
        name: expect.any(String),
        version: expect.any(String),
      });
      expect(metadata["causign.scenario"]).toMatch(/^sha256:/);
      expect(metadata["causign.configuration"]).toMatch(/^sha256:/);
    }
  });
  it("fingerprints change with the scenario and the configuration only", async () => {
    const first = (await identity()).result;
    const again = (await identity()).result;
    expect(again["causign.scenario"]).toBe(first["causign.scenario"]);
    expect(again["causign.configuration"]).toBe(first["causign.configuration"]);
    const other = (await identity({ input: { prompt: "else" } })).result;
    expect(other["causign.scenario"]).not.toBe(first["causign.scenario"]);
    expect(other["causign.configuration"]).toBe(first["causign.configuration"]);
    const named = (await identity({}, { CAUSIGN_TEST_FLAG: "x" })).result;
    expect(named["causign.configuration"]).not.toBe(
      first["causign.configuration"],
    );
  });
  it("does not depend on secret values", async () => {
    const one = (await identity({}, { API_TOKEN: "synthetic-token-one" }))
      .result;
    const two = (await identity({}, { API_TOKEN: "synthetic-token-two" }))
      .result;
    expect(one["causign.configuration"]).toBe(two["causign.configuration"]);
  });
  it("names the models and providers the adapter reported", async () => {
    const s = await run("dx-agent", "generate", {
      input: { question: "q" },
    });
    expect(s.result.metadata!["causign.models"]).toEqual([
      { provider: "mock-provider", model: "mock-model-id" },
    ]);
  });
});
