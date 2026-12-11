import { agentTest, expect } from "@causign/sdk";

export default agentTest("answers from the weather tool", {
  agent: "weather",
  input: { question: "How warm is Lima?" },
  assertions: [
    expect.tool("weather").toHaveBeenCompleted({
      input: { city: "Lima" },
      times: 1,
    }),
    expect.output().toEqual({ answer: "It is 18 degrees in Lima." }),
  ],
});
