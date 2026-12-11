import { agentTest, expect } from "@causign/sdk";

export default agentTest("cites what it retrieved", {
  agent: "rag",
  input: "question",
  assertions: [
    expect.tool("retrieve").toHaveBeenCompleted({ times: 1 }),
    expect.output().toSatisfy({
      evaluator: "citations",
      criteria: "has citations",
    }),
  ],
});
