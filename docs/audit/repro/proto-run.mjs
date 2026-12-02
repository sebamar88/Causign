import { runScenario, runSuite } from "@causign/core";
import { agentTest, expect } from "@causign/sdk";
const modes = [
  "silent",
  "doubleterminal",
  "late",
  "unresolved",
  "completedNoStart",
  "fakemock",
  "noterminal",
  "partial",
  "garbageAfter",
  "lateAfterGrace",
];
const agents = Object.fromEntries(
  modes.map((m) => [m, { command: process.execPath, args: ["proto.mjs", m] }]),
);
agents.echo = { command: process.execPath, args: ["agents.mjs", "echo"] };
const config = {
  schemaVersion: "1",
  agents,
  evaluators: { hang: { module: "hang" } },
};
for (const m of modes) {
  const r = await runScenario(
    agentTest(m, {
      agent: m,
      input: 1,
      timeoutMs: 8000,
      assertions: [
        expect.tool("pay").not.toHaveBeenExecuted(),
        expect.run().toHaveCostLessThan(0.01),
      ],
    }),
    config,
  );
  console.log(
    m,
    "=>",
    r.status,
    r.assertions.map((a) => a.status).join(","),
    r.diagnostics.map((d) => d.message.slice(0, 80)).join("; "),
  );
}
// scale + sequential execution
const many = Array.from({ length: 40 }, (_, i) =>
  agentTest("s" + i, {
    agent: "echo",
    input: i,
    assertions: [expect.output().toEqual(i)],
  }),
);
const t = performance.now();
const s = await runSuite(many, config);
console.log(
  `40 scenarios exit=${s.exitCode} ms=${Math.round(performance.now() - t)} rssMB=${Math.round(process.memoryUsage().rss / 1e6)}`,
);
// evaluator that never resolves, plus abort after 3 s
const ac = new AbortController();
setTimeout(() => ac.abort(), 3000);
const keep = setInterval(() => {}, 1000);
const p = runScenario(
  agentTest("hang", {
    agent: "echo",
    input: "x",
    timeoutMs: 2000,
    assertions: [
      expect.output().toSatisfy({ evaluator: "hang", criteria: "c" }),
    ],
  }),
  config,
  {
    signal: ac.signal,
    evaluatorModuleLoader: async () => ({
      createEvaluator: () => ({ evaluate: () => new Promise(() => {}) }),
    }),
  },
);
console.log(
  "hung evaluator (timeoutMs=2000, abort at 3s):",
  await Promise.race([
    p.then((r) => "returned " + r.status),
    new Promise((r) => {
      setTimeout(() => r("STILL PENDING after 10s"), 10000);
    }),
  ]),
);
clearInterval(keep);
process.exit(0);
