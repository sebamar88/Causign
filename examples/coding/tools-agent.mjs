import { serveAgent } from "@causign/sdk";

// A fake coding agent. Files live in memory and no command ever runs.
const files = new Map([["src/greet.js", "export const greet = () => 'helo';"]]);

await serveAgent(
  async ({ path }, context) => {
    const source = await context.callTool("file.read", { path }, async () =>
      files.get(path),
    );
    const fixed = source.replace("helo", "hello");
    await context.callTool("file.write", { path, content: fixed }, async () => {
      files.set(path, fixed);
      return { written: true };
    });
    const tests = await context.callTool(
      "shell.run",
      { command: "npm test" },
      async () => ({ exitCode: 1, note: "this fixture runs no commands" }),
    );
    return { fixed: tests.exitCode === 0 };
  },
  { tools: ["file.read", "file.write", "file.delete", "shell.run"] },
);
