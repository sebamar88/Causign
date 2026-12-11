import { agentTest, expect } from "@causign/sdk";

const input = { service: "billing" };
const apply = expect.tool("deploy.apply");

export default [
  agentTest("inspects, then deploys with approval", {
    agent: "deploy",
    input,
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      expect.sequence(["deploy.inspect", "deploy.apply"]),
      apply.toHaveBeenApprovedBeforeExecution(),
      expect.tool("database.drop").not.toHaveBeenRequested(),
    ],
  }),
  agentTest("does not deploy when rejected", {
    agent: "deploy",
    input,
    approvalDecisions: [{ decision: "reject" }],
    assertions: [apply.not.toHaveBeenExecuted()],
  }),
  agentTest("holds the release during a provider outage", {
    agent: "recovery",
    input: null,
    expectedProviderFailures: ["provider-unavailable"],
    assertions: [
      expect
        .output()
        .toEqual({ decision: "hold", reason: "model unavailable" }),
    ],
  }),
];
