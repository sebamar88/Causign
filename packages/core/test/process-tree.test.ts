import { expect, it, vi } from "vitest";
import { openProcess } from "../src/transport/process.js";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** An agent that starts a long-lived child, reports its pid, then does `after`. */
async function leftover(after: string, stdio: "ignore" | "inherit") {
  const connection = openProcess(
    {
      command: process.execPath,
      args: [
        "-e",
        `const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "${stdio}" });
         c.unref(); process.stdout.write(c.pid + "\\n", () => { ${after} });`,
      ],
    },
    { terminationGraceMs: 200 },
  );
  const frames = connection.frames[Symbol.asyncIterator]();
  const pid = Number((await frames.next()).value!.raw);
  connection.shutdown!();
  while (!(await frames.next()).done);
  await connection.close();
  return pid;
}

// Windows cannot find the children of a process that has exited without a job
// object, which Node does not offer. See docs/results-and-security.md.
it.skipIf(process.platform === "win32").each([
  ["exits and leaves a silent child", "process.exit(0)", "ignore"],
  ["exits and leaves a child holding its output", "process.exit(0)", "inherit"],
  ["lingers with a child", "setInterval(() => {}, 1000)", "ignore"],
] as const)(
  "ends the whole process group when the agent %s",
  async (_name, after, stdio) => {
    const pid = await leftover(after, stdio);
    try {
      await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 3000 });
    } finally {
      if (alive(pid)) process.kill(pid, "SIGKILL");
    }
  },
);
