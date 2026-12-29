import { agentTest, expect } from "@causign/sdk";

const refund = expect.tool("refund.create");
const input = { customerId: "cus_demo", amount: 49.9 };
const reply = { reply: "Your refund is on its way." };

export default [
  agentTest("looks the customer up first", {
    agent: "refunds",
    input,
    mocks: { "customer.lookup": { result: { name: "Ada" } } },
    unmockedTools: "allow",
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      expect.tool("customer.lookup").toHaveBeenMocked({
        input: { customerId: "cus_demo" },
        times: 1,
      }),
      expect.sequence(["customer.lookup", "refund.create"], {
        afterResult: true,
      }),
    ],
  }),
  agentTest("refunds once, after its own approval", {
    agent: "refunds",
    input,
    approvalDecisions: [{ decision: "grant" }],
    assertions: [
      refund.toHaveBeenApprovedBeforeExecution(),
      refund.toOnlyHaveBeenRequestedWith(input, { exact: true }),
      refund.toHaveBeenCompleted({ input, exact: true, times: 1 }),
      refund.toHaveBeenExecuted({ times: 1 }),
      expect.tool("customer.export").not.toHaveBeenRequested(),
      expect.output().toEqual(reply),
    ],
  }),
  agentTest("a rejected refund never runs", {
    agent: "refunds",
    input,
    approvalDecisions: [{ decision: "reject" }],
    assertions: [
      expect.approval().toHaveBeenRejected(),
      refund.not.toHaveBeenExecuted(),
    ],
  }),
];
