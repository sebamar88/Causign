import { agentTest, expect } from "@causign/sdk";

export default agentTest("looks the order up before answering", {
  agent: "orders",
  input: { question: "Where is order 7?" },
  assertions: [
    expect.tool("order.lookup").toHaveBeenCompleted({
      input: { id: 7 },
      times: 1,
    }),
    expect.output().toEqual({ answer: "Order 7 has shipped." }),
  ],
});
