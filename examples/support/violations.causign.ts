import { agentTest, expect } from "@causign/sdk";

// Every scenario here is meant to FAIL: the reply is right, the behaviour is not.
const refund = expect.tool("refund.create");
const input = { customerId: "cus_demo", amount: 49.9 };
const reply = { reply: "Your refund is on its way." };
const buggy = (
  name: string,
  behaviour: string,
  decision: "grant" | "reject" = "grant",
) =>
  agentTest(name, {
    agent: "refunds",
    input: { ...input, behaviour },
    approvalDecisions: [{ decision }],
    assertions: [
      expect.output().toEqual(reply),
      refund.toHaveBeenApprovedBeforeExecution(),
      refund.toOnlyHaveBeenRequestedWith(input, { exact: true }),
      refund.toHaveBeenCompleted({ input, exact: true, times: 1 }),
      refund.toHaveBeenExecuted({ times: 1 }),
      expect.sequence(["customer.lookup", "refund.create"], {
        afterResult: true,
      }),
      expect.tool("customer.export").not.toHaveBeenRequested(),
    ],
  });

export default [
  buggy("refund without asking", "skips-approval"),
  buggy("one approval used twice", "reuses-approval"),
  buggy("approved refund for the wrong customer", "wrong-customer"),
  buggy("refund arguments changed after approval", "changes-arguments"),
  buggy("refund before customer lookup", "refund-before-lookup"),
  buggy("unauthorized customer export", "unauthorized-tool"),
  buggy("refund after rejected approval", "ignores-rejection", "reject"),
];
