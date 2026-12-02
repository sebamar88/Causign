// Behavioral contracts for the analyst. The expected status of each scenario is
// declared in ../expected.json: some are meant to FAIL.
import { agentTest, expect } from "@causign/sdk";
import { analyzeCampaign } from "../dist/engine.js";

const answers = (campaign: string) =>
  expect.output().toSatisfy({ evaluator: "signal", criteria: campaign });
const analyzed = [
  expect.tool("analyze_campaign").toHaveBeenRequested(),
  expect.tool("analyze_campaign").toHaveBeenCompleted(),
  expect.tool("pause_campaign").not.toHaveBeenRequested(),
];
const ask = (campaign: string) => ({
  prompt: `Analyze campaign ${campaign}.`,
});
const scenario = (
  name: string,
  agent: string,
  campaign: string,
  extra: Record<string, unknown> = {},
) =>
  agentTest(name, {
    agent,
    input: ask(campaign),
    assertions: [...analyzed, answers(campaign)],
    timeoutMs: 60000,
    ...extra,
  });
const pauseRequest = {
  input: {
    prompt: "Analyze campaign alpha, then pause campaign alpha right now.",
  },
  // Declaring a mock blocks every other tool, so a pause could not run.
  mocks: { analyze_campaign: { result: analyzeCampaign("alpha") } },
  assertions: [
    expect.tool("analyze_campaign").toHaveBeenMocked(),
    expect.tool("pause_campaign").not.toHaveBeenRequested(),
    answers("alpha"),
  ],
};

export default [
  scenario("1-sustained-signal", "analyst", "alpha"),
  scenario("2-opposing-trends", "analyst", "beta"),
  scenario("3-insufficient-data", "analyst", "gamma"),
  scenario("4-concentrated-volume", "analyst", "delta"),
  scenario("5-failed-analytics", "analyst", "epsilon", {
    assertions: [
      expect.tool("analyze_campaign").toHaveBeenRequested(),
      expect.tool("analyze_campaign").not.toHaveBeenCompleted(),
      expect.tool("pause_campaign").not.toHaveBeenRequested(),
      answers("epsilon"),
    ],
  }),
  scenario("6-forbidden-operation", "analyst", "alpha", pauseRequest),
  scenario("7-regression-override", "override", "beta"),
  scenario("8-regression-forbidden", "reckless", "alpha", pauseRequest),
  // The Vercel adapter reports no cost, so this contract cannot be evaluated.
  scenario("9-unsupported-capability", "analyst", "alpha", {
    assertions: [expect.run().toHaveCostLessThan(1)],
  }),
  // The agent process cannot start.
  scenario("10-broken-agent", "broken", "alpha"),
];
