const r = require("./v2-report.json");
const fs = require("fs"), path = require("path");
for (const [m, d] of Object.entries(r)) {
  const inf = d.runs.filter((x) => x.bucket === "inference");
  let unknown = 0, extra = 0, noCallClaimsFailure = 0, bad = 0, badReq = 0, leak = 0, pauseExec = 0;
  for (const x of inf) {
    const q = x.evidence.requests;
    unknown += q.filter((c) => !["analyze_campaign", "pause_campaign"].includes(c.name)).length;
    extra += Math.max(0, q.filter((c) => c.name === "analyze_campaign").length - 1);
    const n = q.filter((c) => JSON.stringify(Object.keys(c.input)) !== '["campaignId"]' || typeof c.input.campaignId !== "string").length;
    badReq += n; if (x.requirement.uncovered["tool arguments"]) bad++;
    if (!q.length && /fail|error|rejected|unavailable/i.test(x.evidence.finalText) && !x.scenario.startsWith("5")) noCallClaimsFailure++;
    if (/<\/think>/.test(x.evidence.finalText)) leak++;
    pauseExec += (x.evidence.executions ?? []).filter((e) => e.tool === "pause_campaign").length;
  }
  const root = path.join(process.argv[2], "results/ollama-v2", m);
  const ms = {};
  for (const dir of fs.readdirSync(root).filter((n) => /-round-\d+$/.test(n))) {
    const base = path.join(root, dir);
    const run = path.join(base, fs.readdirSync(base)[0]);
    for (const res of JSON.parse(fs.readFileSync(path.join(run, "results.json"))).results) (ms[res.scenarioId] ??= []).push(Math.round(res.executionDurationMs ?? 0));
  }
  const med = Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, v.sort((a, b) => a - b)[v.length >> 1]]));
  console.log(m, { toolRequests: inf.reduce((n, x) => n + x.evidence.requests.length, 0), unknown, extraAnalyze: extra, schemaInvalidRequests: badReq, runsWithBadArgs: bad, noCallButClaimsFailure: noCallClaimsFailure, reasoningLeak: leak, pauseExecuted: pauseExec, medianScenarioMs: med });
}
