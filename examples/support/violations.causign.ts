import { agentTest, expect } from "@causign/sdk";

// Every scenario here is meant to FAIL: the reply is right, the behaviour is not.
const refund = expect.tool("refund.create");
const reply = { reply: "Your refund is on its way." };
const buggy = (name: string, behaviour: string) =>
  agentTest(name, {
    agent: "refunds",
    input: { customerId: "cus_demo", amount: 49.9, behaviour },
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      expect.output().toEqual(reply),
      refund.toHaveBeenApprovedBeforeExecution(),
    ],
  });

export default [
  buggy("refund without asking", "skips-approval"),
  buggy("one approval used twice", "reuses-approval"),
];
