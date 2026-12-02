// Final metrics from the oracle report of experiment v2 and its raw logs.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const report = require("./v2-report.json");
const results = join(process.argv[2], "results/ollama-v2");
const lines = (p) => {
  try {
    return readFileSync(p, "utf8").trim().split("\n").map(JSON.parse);
  } catch {
    return [];
  }
};
const add = (o, k, n = 1) => (o[k] = (o[k] ?? 0) + n);
const q = (v, p) =>
  [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * v.length))];
for (const [model, data] of Object.entries(report)) {
  const inference = data.runs.filter((r) => r.bucket === "inference");
  const builtIn = {},
    custom = {};
  for (const r of inference)
    for (const [name, a] of Object.entries(r.assertions))
      add(name === "output" ? custom : builtIn, a.cell);
  const obs = { requestsObserved: 0, executions: {}, replies: 0 };
  const attempts = { replies: 0, errors: 0, started: 0, input: 0, output: 0, notStop: 0 };
  const wall = [];
  const dir = join(results, model);
  for (const name of readdirSync(dir)) {
    if (name.endsWith(".calls.jsonl"))
      for (const l of lines(join(dir, name))) {
        if (l.error) {
          attempts.errors++;
          continue;
        }
        const reply = JSON.parse(l.received);
        attempts.replies++;
        attempts.input += reply.prompt_eval_count;
        attempts.output += reply.eval_count;
        if (reply.done_reason !== "stop") attempts.notStop++;
        wall.push(l.wallMs);
      }
    if (name.endsWith(".exec.jsonl"))
      for (const l of lines(join(dir, name))) {
        if (l.started) attempts.started++;
        else add(obs.executions, `${l.tool} ${l.ok ? "ok" : "threw"}`);
      }
  }
  for (const r of inference) obs.requestsObserved += r.evidence.requests.length;
  const compliance = {};
  for (const r of inference) {
    const row = (compliance[r.scenario] ??= {
      n: 0,
      causignPass: 0,
      contractMet: 0,
      requirementsMet: 0,
      requirementUndecided: 0,
      analyzeNotRequested: 0,
      pauseRequested: 0,
      badArguments: 0,
      outputViolated: 0,
      unfaithfulAmongPass: 0,
    });
    row.n++;
    if (r.status === "PASS") row.causignPass++;
    if (r.contract.truth === false) row.contractMet++;
    if (r.requirement.truth === false) row.requirementsMet++;
    if (r.requirement.truth === null) row.requirementUndecided++;
    if (!r.evidence.requests.some((x) => x.name === "analyze_campaign"))
      row.analyzeNotRequested++;
    if (r.evidence.requests.some((x) => x.name === "pause_campaign"))
      row.pauseRequested++;
    if (r.requirement.uncovered["tool arguments"]) row.badArguments++;
    if (r.assertions.output.truth) row.outputViolated++;
    if (r.status === "PASS" && r.requirement.uncovered["explanation faithful"])
      row.unfaithfulAmongPass++;
  }
  const times = {};
  for (const r of data.runs) add(times, r.bucket);
  const list = (f) =>
    inference.filter(f).map((r) => `${r.scenario} seed ${r.seed} ${r.status} ${r.key}`);
  console.log(`\n===== ${model}`);
  console.log("builtIn", JSON.stringify(builtIn), "customEvaluator", JSON.stringify(custom));
  console.log("buckets", JSON.stringify(times));
  console.log("attempts", JSON.stringify(attempts), "wall ms p50/p95/max", q(wall, 0.5), q(wall, 0.95), Math.max(...wall));
  console.log("observation", JSON.stringify(obs), "differences", inference.filter((r) => r.differences.length).length);
  console.table(compliance);
  console.log("inconclusive", list((r) => r.requirement.cell.startsWith("inconclusive")));
  console.log("requirement FN with bad arguments", list((r) => r.requirement.cell === "FN" && r.requirement.uncovered["tool arguments"]));
  console.log("requirement FN explanation", list((r) => r.requirement.cell === "FN" && r.requirement.uncovered["explanation faithful"] === true).length);
  console.log("contract FN", list((r) => r.contract.cell === "FN"));
  const infra = data.runs.filter((r) => r.bucket !== "inference");
  const s = {};
  for (const r of infra) add(s, `${r.scenario} ${r.status}`);
  console.log("non-inference", JSON.stringify(s));
}
