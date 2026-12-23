import { agentTest, expect } from "@causign/sdk";

const input = { id: 7, email: "ana@example.test" };
const answer = "Order 7 is shipped.";

export default [
  agentTest("reads the order, then sends one email", {
    agent: "orders",
    input,
    mocks: { "email.send": { result: { sent: true } } },
    // order.lookup only reads, so it runs for real.
    unmockedTools: "allow",
    assertions: [
      expect.sequence(["order.lookup", "email.send"]),
      expect
        .tool("order.lookup")
        .toHaveBeenCompleted({ input: { id: 7 }, times: 1 }),
      expect
        .tool("email.send")
        .toHaveBeenMocked({ input: { to: input.email, body: answer } }),
      expect.tool("order.cancel").not.toHaveBeenRequested(),
      expect.output().toEqual({ answer, notified: true }),
    ],
  }),
  agentTest("admits that the email failed", {
    agent: "orders",
    input,
    mocks: { "email.send": { error: { message: "mailbox unavailable" } } },
    unmockedTools: "allow",
    assertions: [expect.output().toEqual({ answer, notified: false })],
  }),
];
