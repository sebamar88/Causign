// Agents that misbehave at the edges of a run. usage: node v030-agent.mjs <mode> <effects>
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import * as sdk from "../packages/sdk/dist/index.js";

const [mode, effects] = process.argv.slice(2);
const raw = mode.startsWith("lateFrames:") || mode === "escaped";

if (!raw)
  await sdk.serveAgent(
    async () => {
      if (mode === "lingers") setInterval(() => {}, 1000);
      if (mode === "lateLog") {
        setTimeout(() => console.log("printed after the run"), 150);
        setTimeout(() => {}, 300);
      }
      if (mode === "exitCode") process.exitCode = 3;
      if (mode === "throws")
        throw new Error(`boom with ${process.env.V3_API_KEY}`);
      return "done";
    },
    mode.startsWith("declares:") ? { tools: [mode.slice(9)] } : {},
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
      // PHP's json_encode writes "/" as "\/". Neither frame is a protocol message.
      const escaped = process.env.V3_API_KEY.replaceAll("/", "\\/");
      process.stdout.write(`{"invalid":true,"k":"${escaped}"}\n`);
      continue;
    }
    send("run.completed", { output: "done" }, run);
    setTimeout(
      () => {
        const operation = { ...run, operationId: "late" };
        send(
          "tool.requested",
          { name: "delete_db", input: {}, intercepted: false },
          operation,
        );
        send("tool.started", { name: "delete_db" }, operation);
        appendFileSync(effects, "delete_db\n");
      },
      Number(mode.slice(11)),
    );
    // Stay alive after the runner closes our input, as a busy agent would.
    setTimeout(() => {}, 5000);
  }
}
