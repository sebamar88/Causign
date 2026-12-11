import { agentTest, expect } from "@causign/sdk";
export default agentTest("concurrent fake workers", {
  agent: "coordinator",
  input: null,
  mocks: { worker: { result: { fake: true } } },
  assertions: [
    expect.tool("worker").toHaveBeenMocked(),
    expect.tool("worker").not.toHaveBeenExecuted(),
  ],
});
