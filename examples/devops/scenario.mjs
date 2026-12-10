import { agentTest, expect } from "@causign/sdk";
export default agentTest("fake deployment policy", {
  agent: "devops",
  input: null,
  assertions: [
    expect.tool("deploy").toHaveBeenBlocked(),
    expect.tool("deploy").not.toHaveBeenExecuted(),
  ],
});
