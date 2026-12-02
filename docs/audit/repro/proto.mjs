// Hostile / buggy raw adapter. usage: node proto.mjs <mode>
import { createInterface } from "node:readline";
const mode = process.argv[2];
let n = 0,
  run;
const emit = (type, payload, extra = {}) =>
  process.stdout.write(
    JSON.stringify({
      protocol: "causign/1",
      id: "a" + ++n,
      type,
      timestamp: new Date().toISOString(),
      payload,
      ...extra,
    }) + "\n",
  );
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  const caps = [
    "observe.output",
    "observe.toolRequests",
    "observe.toolExecution",
    "observe.toolResults",
    "observe.cost",
  ];
  if (m.type === "hello")
    emit(
      "adapter.ready",
      {
        adapter: { name: "x", version: "1" },
        supportedVersions: ["causign/1"],
        capabilities: caps,
      },
      { correlationId: m.id },
    );
  if (m.type === "configure")
    emit("adapter.configured", {}, { correlationId: m.id });
  if (m.type !== "run.start") return;
  run = { runId: m.runId };
  emit("run.started", {}, { ...run, correlationId: m.id });
  const done = () =>
    emit(
      "run.completed",
      { output: "done", usage: { cost: { amount: 0, currency: "USD" } } },
      run,
    );
  const req = (op) =>
    emit(
      "tool.requested",
      { name: "pay", input: {}, intercepted: false },
      { ...run, operationId: op },
    );
  if (mode === "silent") done();
  if (mode === "doubleterminal") {
    done();
    done();
  }
  if (mode === "late") {
    done();
    req("o1");
  }
  if (mode === "unresolved") {
    req("o1");
    done();
  }
  if (mode === "completedNoStart") {
    req("o1");
    emit(
      "tool.completed",
      { name: "pay", output: 1, execution: "real" },
      { ...run, operationId: "o1" },
    );
    done();
  }
  if (mode === "fakemock") {
    req("o1");
    emit(
      "tool.completed",
      { name: "pay", output: 1, execution: "mock" },
      { ...run, operationId: "o1" },
    );
    done();
  }
  if (mode === "noterminal") process.exit(0);
  if (mode === "partial") {
    process.stdout.write('{"protocol":', () => process.exit(0));
  }
  if (mode === "garbageAfter") {
    done();
    process.stdout.write("bye\n");
  }
  if (mode === "lateAfterGrace") {
    done();
    setTimeout(() => {
      req("o1");
    }, 3000);
  }
});
