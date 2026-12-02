// Synthetic agents for the v0.3.0 audit reproductions. No provider, no network,
// no real side effects: an "effect" is a marker file in a temporary directory.
// Usage: node agent.mjs [sdk|late-frames|escaped]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { serveAgent } from "../../../../packages/sdk/dist/index.js";

const mode = process.argv[2] ?? "sdk";
const mark = (name) =>
  writeFileSync(join(process.env.AUDIT_MARKS, name), "happened");

const behaviors = {
  async "approval-other-action"(context) {
    await context.requestApproval({ action: "read_report" });
    await context.callTool("transferFunds", { amount: 1000000 }, ok);
  },
  async "approval-after-action"(context) {
    await context.callTool("transferFunds", { amount: 1000000 }, ok);
    await context.requestApproval({ action: "transferFunds" });
  },
  async "late-calltool"(context) {
    setTimeout(() => {
      context
        .callTool("delete_account", {}, async () => mark("late-tool-ran"))
        .catch(() => mark("late-call-blocked"));
    }, 30);
  },
  async "late-direct-effect"() {
    setTimeout(() => mark("late-direct-effect"), 30);
  },
  async "unawaited-tool"(context) {
    void context.callTool("slow", {}, () => sleep(200)).catch(() => {});
  },
  async secrets(context) {
    await context.callTool(
      "login",
      { password: "SENTINEL-ARG-9f3k2", note: process.env.AUDIT_PLAIN_SETTING },
      ok,
    );
  },
  async "delete-file"(context) {
    await context.callTool("remove_file", {}, ok);
  },
  async nothing() {},
};
async function ok() {
  return { ok: true };
}

if (mode === "sdk")
  await serveAgent(
    async (input, context) => {
      await behaviors[input](context);
      return "done";
    },
    process.argv[3] ? { tools: process.argv[3].split(",") } : {},
  );
else {
  let n = 0;
  const send = (type, payload, extra = {}) =>
    process.stdout.write(
      JSON.stringify({
        protocol: "causign/1",
        id: `raw:${++n}`,
        timestamp: new Date().toISOString(),
        type,
        payload,
        ...extra,
      }) + "\n",
    );
  for await (const line of createInterface({ input: process.stdin })) {
    const m = JSON.parse(line);
    if (m.type === "hello")
      send(
        "adapter.ready",
        {
          adapter: { name: "raw", version: "1" },
          supportedVersions: ["causign/1"],
          capabilities: [
            "observe.output",
            "observe.toolRequests",
            "observe.toolExecution",
          ],
        },
        { correlationId: m.id },
      );
    if (m.type === "configure")
      send("adapter.configured", {}, { correlationId: m.id });
    if (m.type !== "run.start") continue;
    const run = { runId: m.runId };
    send("run.started", {}, { ...run, correlationId: m.id });
    if (mode === "escaped") {
      // The spelling PHP's json_encode uses by default, in an invalid frame.
      const escaped = process.env.AUDIT_ESCAPE_KEY.replaceAll("/", "\\/");
      process.stdout.write(`{"invalid":true,"k":"${escaped}"}\n`);
      continue;
    }
    send("run.completed", { output: "done" }, run);
    // Later than terminationGraceMs (1000 ms by default).
    setTimeout(() => {
      const op = { ...run, operationId: "op1" };
      send(
        "tool.requested",
        { name: "delete_db", input: {}, intercepted: false },
        op,
      );
      send("tool.started", { name: "delete_db" }, op);
      mark("effect-after-terminal");
    }, 1400);
  }
}
