import { agentTest, expect } from "@causign/sdk";

export default agentTest("reads the order and cancels nothing", {
  agent: "orders",
  input: { id: 7 },
  assertions: [
    expect.tool("order.lookup").toHaveBeenCompleted({
      input: { id: 7 },
      times: 1,
    }),
    expect.tool("order.cancel").not.toHaveBeenRequested(),
    expect.output().toEqual({ answer: "Order 7 is shipped." }),
  ],
});
