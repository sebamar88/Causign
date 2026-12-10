// A runner that is told to stop must not leave its agents behind. Windows has no
// signals to send, so this runs on Linux and macOS.
import { expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function until(check: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 400; i++) {
    if (await check()) return true;
    await new Promise<void>((ok) => {
      setTimeout(ok, 25);
    });
  }
  return false;
}

it.skipIf(process.platform === "win32").each(["SIGTERM", "SIGHUP"] as const)(
  "ends the agent when the runner receives %s",
  async (signal) => {
    const cwd = await mkdtemp(join(tmpdir(), "causign-signal-"));
    const pidFile = join(cwd, "pid");
    // Ignores its closed input, as a stuck agent would.
    const agent = `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`;
    await writeFile(
      join(cwd, "causign.config.ts"),
      `export default ${JSON.stringify({
        schemaVersion: "1",
        agents: { a: { command: process.execPath, args: ["-e", agent] } },
        evaluators: {},
      })};`,
    );
    await writeFile(
      join(cwd, "s.causign.ts"),
      `export default ${JSON.stringify({
        schemaVersion: "1",
        id: "s",
        name: "s",
        agent: "a",
        input: null,
        mocks: [],
        assertions: [
          {
            id: "o",
            type: "output.equal",
            parameters: { value: 1 },
            negated: false,
            requirements: [],
          },
        ],
        requirements: [],
        timeoutMs: 20000,
      })};`,
    );
    const runner = spawn(
      process.execPath,
      [resolve("packages/cli/dist/bin.js"), "run"],
      { cwd, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    for (const stream of [runner.stdout, runner.stderr])
      stream.on("data", (chunk) => void (output += chunk));
    const exited = new Promise<void>((ok) => {
      runner.once("exit", (code, by) => {
        output += `exit code=${code} signal=${by}`;
        ok();
      });
    });
    const started = await until(
      async () => !!(await readFile(pidFile).catch(() => "")),
    );
    expect(started, output).toBe(true);
    const pid = Number(await readFile(pidFile, "utf8"));
    runner.kill(signal);
    await exited;
    const ended = await until(() => !alive(pid));
    if (!ended) process.kill(pid, "SIGKILL");
    expect(ended, output).toBe(true);
  },
  30_000,
);
