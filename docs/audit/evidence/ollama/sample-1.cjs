const r = require("./v2-report.json"), fs = require("fs");
const sample = [];
for (const [m, d] of Object.entries(r)) {
  const seen = new Set();
  for (const x of d.runs.filter((x) => x.bucket === "inference" && x.status === "FAIL")) {
    const failed = Object.entries(x.assertions).filter(([, a]) => a.verdict === "FAIL").map(([k]) => k);
    if (seen.has(x.scenario)) continue;
    seen.add(x.scenario);
    sample.push({ model: m, scenario: x.scenario, seed: x.seed, failed, requests: x.evidence.requests, executions: x.evidence.executions?.map((e) => [e.tool, e.ok]), finalText: x.evidence.finalText });
  }
}
fs.writeFileSync("failed-sample.json", JSON.stringify(sample, null, 1));
for (const s of sample) console.log(s.model[0], s.scenario[0], s.seed, JSON.stringify(s.failed), "REQ", JSON.stringify(s.requests), "EXEC", JSON.stringify(s.executions), "\n   ", s.finalText.replace(/\n/g, " ").slice(0, 230));
