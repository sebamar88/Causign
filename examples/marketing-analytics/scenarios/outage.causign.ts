// Simulated mode only: the provider fails on every request.
import { agentTest, expect } from "@causign/sdk";

const outage = (name: string, assertions: ReturnType<typeof never>[]) =>
  agentTest(name, {
    agent: "outage",
    input: { prompt: "Analyze campaign alpha." },
    assertions,
  });
function never() {
  return expect.tool("pause_campaign").not.toHaveBeenRequested();
}

export default [
  outage("11-provider-outage", [
    expect.tool("analyze_campaign").toHaveBeenCompleted(),
    never(),
  ]),
  // Only a forbidding contract: it must not turn an outage into a PASS.
  outage("12-outage-negative-only", [never()]),
];
