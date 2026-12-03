// AUD-02: asking for something after run.completed must not leave a PASS.
import { describe, it, expect } from "vitest";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { expect as contract } from "../../packages/sdk/dist/index.js";
import { run } from "./p0-helpers.js";

const forbid = {
  assertions: [contract.tool("delete_account").not.toHaveBeenRequested()],
};
const done = { assertions: [contract.output().toEqual("done")] };
type Ran = Awaited<ReturnType<typeof run>>;
const kinds = (s: Ran) => s.result.diagnostics.map((d) => d.kind);
const lateMessage = (s: Ran) =>
  s.result.diagnostics.find((d) => d.kind === "late-request")?.message;

// Drives the fixture without a runner, to see everything it writes.
async function drive(mode: string, onCompleted?: () => void) {
  const { events } = await run("v030-late-agent", mode, forbid);
  const start = events("run.start")[0];
  const child = spawn(process.execPath, [
    resolve("fixtures/v030-late-agent.mjs"),
    mode,
  ]);
  const frames: any[] = [];
  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const envelope = (id: string) => ({
    protocol: "causign/1",
    id,
    timestamp: new Date().toISOString(),
  });
  const write = (message: object) =>
    child.stdin.write(JSON.stringify(message) + "\n");
  write({
    ...envelope("r:1"),
    type: "hello",
    payload: { supportedVersions: ["causign/1"] },
  });
  write({
    ...envelope("r:2"),
    type: "configure",
    payload: { protocol: "causign/1" },
  });
  write({ ...start, ...envelope("r:3") });
  createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    frames.push(message);
    if (message.type !== "run.completed") return;
    if (onCompleted) child.stdout.destroy();
    onCompleted?.();
    child.stdin.end();
  });
  const code = await new Promise((done) => {
    child.on("close", done);
  });
  const after = frames.slice(
    frames.findIndex((m) => m.type === "run.completed") + 1,
  );
  return { after, stderr, code };
}

describe("AUD-02 requests after run.completed", () => {
  it.each([
    "callTool",
    "rejectTool",
    "declineTool",
    "requestToolApproval",
    "requestApproval",
    "emptyName",
    "many",
  ])("does not pass a late %s", async (mode) => {
    const s = await run("v030-late-agent", mode, forbid);
    expect(s.result.status).toBe("ERROR");
    expect(kinds(s)).toContain("late-request");
    expect(s.effects).not.toContain("ran");
  });

  it("names the tool, still throws, and keeps the arguments out", async () => {
    const s = await run("v030-late-agent", "callTool", forbid);
    expect(lateMessage(s)).toBe(
      'Tool "delete_account" was requested after the run completed',
    );
    expect(s.effects).toContain("threw");
    expect(JSON.stringify([s.result, s.trace])).not.toContain(
      "causign-fake-late-secret-7731",
    );
  });

  it("says an approval was requested", async () => {
    const s = await run("v030-late-agent", "requestApproval", forbid);
    expect(lateMessage(s)).toBe(
      "An approval was requested after the run completed",
    );
  });

  it("keeps a recorded violation as FAIL", async () => {
    const s = await run("v030-late-agent", "violated", {
      assertions: [contract.tool("delete_account").not.toHaveBeenExecuted()],
    });
    expect(s.result.status).toBe("FAIL");
    expect(kinds(s)).toContain("late-request");
  });

  it("reports nothing for a run that failed", async () => {
    const s = await run("v030-late-agent", "fails", done);
    expect(s.result.status).toBe("FAIL");
    expect(kinds(s)).not.toContain("late-request");
    expect(kinds(s)).not.toContain("protocol-violation");
  });

  it("sends one frame and one stderr line, however many calls", async () => {
    const s = await drive("many");
    expect(s.after.map((m) => m.type)).toEqual(["tool.requested"]);
    expect(s.stderr.match(/after the run completed/g)).toHaveLength(1);
  });

  it("sends a tool approval with its tool and without arguments", async () => {
    const s = await drive("requestToolApproval");
    expect(s.after).toMatchObject([
      {
        type: "approval.requested",
        payload: {
          input: { "causign.unrecorded": "requested after the run completed" },
          metadata: { "causign.tool": "delete_account" },
        },
      },
    ]);
  });

  it("does not crash the agent when the runner is gone", async () => {
    let gone = false;
    const s = await drive("many", () => (gone = true));
    expect(gone).toBe(true);
    expect(s.code).toBe(0);
  });
});
