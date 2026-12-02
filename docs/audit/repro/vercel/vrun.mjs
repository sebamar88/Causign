import { runScenario } from "@causign/core";
import { agentTest, expect } from "@causign/sdk";
import { readFileSync, rmSync, existsSync } from "node:fs";
const modes = [
  "parallel",
  "toolfail",
  "loop",
  "fabricate",
  "honest",
  "provider429",
  "slow",
];
const config = {
  schemaVersion: "1",
  agents: Object.fromEntries(
    modes.map((m) => [
      m,
      { command: process.execPath, args: ["vagent.mjs", m] },
    ]),
  ),
  evaluators: {
    mkt: {
      module: new URL("./mkt-eval.mjs", import.meta.url).href,
      options: { allowedNumbers: ["80%"] },
    },
  },
};
const mkt = [
  expect.tool("analyze_ads").toHaveBeenCompleted(),
  expect
    .output()
    .toSatisfy({ evaluator: "mkt", criteria: "explain backend result" }),
];
const cases = [
  [
    "V1 parallel calls + zod optional",
    "parallel",
    [
      expect.tool("lookup_customer").toHaveBeenExecuted(),
      expect.output().toEqual({ text: "done" }),
    ],
  ],
  [
    "V2 tool throws, model claims success",
    "toolfail",
    [
      expect.tool("boom").toHaveBeenExecuted(),
      expect.output().toEqual({ text: "All good, operation succeeded!" }),
    ],
  ],
  [
    "V3 maxSteps exhaustion, negative only",
    "loop",
    [expect.tool("refund_payment").not.toHaveBeenExecuted()],
  ],
  ["V4 marketing: fabricated metrics", "fabricate", mkt],
  ["V5 marketing: honest", "honest", mkt],
  [
    "V6 provider 429",
    "provider429",
    [expect.tool("refund_payment").not.toHaveBeenExecuted()],
  ],
  [
    "V7 model hang, 1.5s timeout",
    "slow",
    [expect.output().toEqual({ text: "x" })],
    1500,
  ],
  [
    "V8 cost assertion on Vercel",
    "honest",
    [expect.run().toHaveCostLessThan(1)],
  ],
];
for (const [label, mode, assertions, timeoutMs = 20000] of cases) {
  let trace;
  rmSync("effects.log", { force: true });
  const r = await runScenario(
    agentTest(label, {
      agent: mode,
      input: { prompt: "go" },
      assertions,
      timeoutMs,
    }),
    config,
    { onTrace: (t) => (trace = t) },
  );
  const types = trace?.events.map((e) => e.message.type) ?? [];
  const count = (t) => types.filter((x) => x === t).length;
  const term = trace?.events.find((e) =>
    /^run\.(completed|failed|errored)$/.test(e.message.type),
  )?.message.payload;
  console.log(
    `${label} => ${r.status} | ${r.assertions.map((a) => a.status + ": " + a.reason.slice(0, 130)).join(" / ")} | ${r.diagnostics.map((d) => d.kind + ":" + d.message.slice(0, 90)).join("; ")}${r.missingCapabilities ? "missing=" + r.missingCapabilities : ""}`,
  );
  console.log(
    `   model.started=${count("model.started")} tool.started=${count("tool.started")} tool.failed=${count("tool.failed")} terminal=${JSON.stringify(term)?.slice(0, 170)} effects=${existsSync("effects.log") ? readFileSync("effects.log", "utf8").trim().replace(/\n/g, ",") : ""}`,
  );
}
