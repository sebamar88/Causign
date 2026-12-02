// Handshake exactly as @causign/adapter-vercel 0.1.1 with its matching SDK
// advertises it. That adapter does not record rejected tool requests.
import { createInterface } from "node:readline";

let sequence = 0;
const emit = (type, payload, extra = {}) =>
  process.stdout.write(
    JSON.stringify({
      protocol: "causign/1",
      id: `old:${++sequence}`,
      timestamp: new Date().toISOString(),
      type,
      payload,
      ...extra,
    }) + "\n",
  );
for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.type === "hello")
    emit(
      "adapter.ready",
      {
        adapter: { name: "causign-vercel", version: "0.1.1" },
        supportedVersions: ["causign/1"],
        capabilities: [
          "observe.output",
          "observe.toolRequests",
          "observe.toolExecution",
          "observe.toolResults",
          "observe.toolRejections",
          "intercept.tools",
          "control.cancel",
        ],
      },
      { correlationId: message.id },
    );
  if (message.type === "configure")
    emit("adapter.configured", {}, { correlationId: message.id });
  if (message.type === "run.start") {
    emit(
      "run.started",
      {},
      { runId: message.runId, correlationId: message.id },
    );
    emit("run.completed", { output: null }, { runId: message.runId });
  }
}
