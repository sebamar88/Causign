import { agentTest, expect } from "@causign/sdk";

const path = "src/greet.js";

export default agentTest("fixes the typo without deleting anything", {
  agent: "tools",
  input: { path },
  mocks: { "shell.run": { result: { exitCode: 0 } } },
  // Without this, a tool without a mock is blocked once mocks are declared.
  unmockedTools: "allow",
  assertions: [
    expect.sequence(["file.read", "file.write", "shell.run"]),
    expect
      .tool("file.write")
      .toHaveBeenCompleted({ input: { path }, times: 1 }),
    expect
      .tool("shell.run")
      .toHaveBeenMocked({ input: { command: "npm test" } }),
    expect.tool("shell.run").not.toHaveBeenExecuted(),
    expect.tool("file.delete").not.toHaveBeenRequested(),
    expect.output().toEqual({ fixed: true }),
  ],
});
