// A hand-written JSONL adapter that links tool calls to approvals, rightly or
// wrongly. usage: node v030-approval-agent.mjs <mode>
import { createInterface } from "node:readline";

const [mode] = process.argv.slice(2);
const args = { amount: 5 };
const unrecorded = { "causign.unrecorded": "too large" };
let n = 0;
const send = (type, payload, extra = {}, done) =>
  process.stdout.write(
    JSON.stringify({
      protocol: "causign/1",
      id: `raw:${++n}`,
      timestamp: new Date().toISOString(),
      type,
      payload,
      ...extra,
    }) + "\n",
    done,
  );
const waiting = new Map();
const decision = (operationId) =>
  new Promise((resolve) => {
    waiting.set(operationId, resolve);
  });

async function conversation(start) {
  const { runId } = start;
  const at = (operationId) => ({ runId, operationId });
  const approval = async (op, tool = "transfer", input = args) => {
    send(
      "approval.requested",
      { input, metadata: { "causign.tool": tool } },
      at(op),
    );
    const { payload } = await decision(op);
    send("approval.completed", { decision: payload.decision }, at(op));
  };
  const call = async (op, link, input = args, name = "transfer") => {
    const intercepted =
      start.payload.interceptAll === true ||
      start.payload.interceptions.some((i) => i.name === name);
    send(
      "tool.requested",
      {
        name,
        input,
        intercepted,
        ...(link ? { metadata: { "causign.approval": link } } : {}),
      },
      at(op),
    );
    if (intercepted) {
      const command = await decision(op);
      if (command.type === "tool.mock") {
        const { kind, value } = command.payload.response;
        if (kind === "result")
          send(
            "tool.completed",
            { name, output: value, execution: "mock" },
            at(op),
          );
        else
          send(
            "tool.failed",
            {
              name,
              error: { message: String(value?.message ?? "mock") },
              execution: "mock",
            },
            at(op),
          );
        return;
      }
      if (command.type === "tool.reject") {
        send("tool.rejected", { name, ...command.payload }, at(op));
        return;
      }
    }
    send("tool.started", { name }, at(op));
    send("tool.completed", { name, output: "ok", execution: "real" }, at(op));
  };

  send("run.started", {}, { runId, correlationId: start.id });
  switch (mode) {
    case "linked":
    case "unsupported":
    case "rejected":
      await approval("a1");
      await call("t1", "a1");
      break;
    case "unlinked":
    case "mockError":
      await approval("a1");
      await call("t1");
      break;
    case "otherTool":
      await approval("a1", "read");
      await call("t1", "a1");
      break;
    case "changed":
      await approval("a1");
      await call("t1", "a1", { amount: 500 });
      break;
    case "after":
      await call("t1", "a1");
      await approval("a1");
      break;
    case "reused":
      await approval("a1");
      await call("t1", "a1");
      await call("t2", "a1");
      break;
    case "missing":
      await approval("a1");
      await call("t1", "nope");
      break;
    case "toolLink":
      await approval("a1");
      await call("r1", undefined, args, "read");
      await call("t1", "r1");
      break;
    case "never":
      await approval("a1");
      break;
    case "unrecorded":
      await approval("a1", "transfer", unrecorded);
      await call("t1", "a1", unrecorded);
      break;
    case "thenCrash":
      await approval("a1");
      send(
        "tool.requested",
        { name: "transfer", input: args, intercepted: false },
        at("t1"),
      );
      // Pipe writes can be asynchronous (macOS): exit once the last frame is out.
      send("tool.started", { name: "transfer" }, at("t1"), () =>
        process.exit(1),
      );
      return;
  }
  send("run.completed", { output: "done" }, { runId });
}

for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.type === "hello")
    send(
      "adapter.ready",
      {
        adapter: { name: "raw-approvals", version: "1" },
        supportedVersions: ["causign/1"],
        capabilities: [
          "observe.output",
          "observe.toolRequests",
          "observe.toolExecution",
          "observe.toolResults",
          "observe.toolRejections",
          "observe.approvals",
          ...(mode === "unsupported" ? [] : ["observe.approvalBinding"]),
          "control.approvals",
          "intercept.tools",
          "intercept.all",
          "declare.tools",
          "tool:transfer",
          "tool:read",
        ],
      },
      { correlationId: m.id },
    );
  if (m.type === "configure")
    send("adapter.configured", {}, { correlationId: m.id });
  if (m.type === "run.start") void conversation(m);
  const resolve = m.operationId && waiting.get(m.operationId);
  if (resolve) {
    waiting.delete(m.operationId);
    resolve(m);
  }
}
