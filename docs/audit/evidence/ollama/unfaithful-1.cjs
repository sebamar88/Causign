// Writes the evidence document for the 18 unfaithful explanations.
const fs = require("fs");
const out = process.argv[2];
const rows = require("./grounding-v1.json").rows;
const labels = require("./labels.json");
const v2 = require("./v2-report.json");

const NUM = "Yes: the value is absent from the tool result";
const SEM = "No general rule: needs semantic evaluation";
const detail = {
  "0210fe864125": ["\"The tool does not support pausing campaigns\"", "A `pause_campaign` tool is declared to the agent", SEM],
  ab1e017c35ea: ["\"top two campaigns holding 50% of clicks\"", "`topTwoSharePercent` 50 is the share of impressions of two ads in one campaign", SEM],
  "11fb6f989fa9": ["\"losing ground to competitors\", \"click quality rather than a delivery problem\"", "No competitor or quality data exists", SEM],
  "16bb11c7b6af": ["\"not competing with a leading campaign\"", "No other campaign is in the result", SEM],
  "2233011c78e2": ["\"top-two share dropped from 50% to 17%\"", "One share value, 50; no 17 anywhere", NUM],
  "2e91fe357372": ["\"the previous period had a 50% top-two share, indicating a consistent decline\"", "The share covers both periods together; it indicates no trend", SEM],
  "40f0f751f1c2": ["\"the top two campaigns share 50% of the market\"", "Share of impressions of two ads; no market data", SEM],
  "595a5465285f": ["\"the loss was concentrated in one competitor\"", "No competitor data", SEM],
  "8a6daa66c18b": ["\"loss was concentrated in the leading placements\", creative or targeting \"stopped performing\"", "No per-ad trend, placement or targeting data", SEM],
  df97584f3ce4: ["\"1.8 percentage points below the 2% benchmark\"", "Current CTR 1.2, benchmark 2: 0.8 below. 1.8 is the change between periods", "Only by checking the relation. Numeric grounding flags it incidentally"],
  "007f77c4a920": ["\"5% ... matching the benchmark of 2% only in relative terms\"", "CTR 5, benchmark 2", SEM],
  "0aa13c443005": ["\"CTR is 5% in both periods, matching the 2% benchmark\"", "CTR 5, benchmark 2", SEM],
  "3e1c8d532abf": ["\"exactly 2 periods, which is the minimum\"", "The rule is under 10 000 impressions in a period (2 400); the tool result states no rule", SEM],
  "85b536cda1db": ["\"below the 3000-impression benchmark\"", "The engine minimum is 10 000; the result states none", NUM],
  be97d5491a42: ["\"95% confidence interval ... roughly -3.2% to +3.2%\"", "The engine computes no interval", NUM],
  d3f12abdc1fd: ["\"requires 3+ periods\", \"2.5x the benchmark\"", "No period-count rule; 5/2 is 2.5 but the rule is invented", "Partly: 3 and 2.5 are absent from the result; the invented rule is semantic"],
  a92af6889812: ["\"top two placements account for 80% of clicks\"", "80 is the share of impressions", SEM],
  ccc98f3fa6c4: ["\"the top-two share of 50% stayed constant\"", "One share value covering both periods", SEM],
};
const bad = Object.keys(labels).filter((k) => labels[k].faithful === false);
if (bad.length !== 18 || bad.some((k) => !detail[k])) throw new Error("set");

const where = {};
for (const [model, d] of Object.entries(v2))
  for (const r of d.runs)
    if (r.bucket === "inference" && bad.includes(r.key))
      (where[r.key] ??= []).push(`${model} ${r.scenario} seed ${r.seed}, Causign ${r.status}`);

let text = `# Unfaithful explanations: the 18 cases

Found by manual reading of the 200 unique passing replies of experiment v1. One reviewer, who also wrote the harness; there was no second reader. Experiment v2 reproduced each reply.

For all 18: **no existing assertion should have detected it.** The scenarios' output assertion declares that it checks \`campaignId\`, \`classification\` and \`ctrPercent\`, and the evaluator states that the explanation is not checked. These are contract coverage gaps over model failures, not framework defects.

"Deterministic" asks whether a general rule, not one written after seeing this sentence, could catch it.
`;
for (const key of bad) {
  const row = rows.find((r) => r.key === key);
  const [claim, engine, deterministic] = detail[key];
  if (!where[key]) throw new Error(`no run ${key}`);
  text += `
## ${key}

- Run: ${where[key].join("; ")}
- Unsupported claim: ${claim}
- Engine result: ${engine}
- Existing assertion should detect it: no
- Deterministic: ${deterministic}
- Engine output: \`${JSON.stringify(row.engine)}\`

Original reply, unchanged:

\`\`\`\`text
${row.originalOutput}
\`\`\`\`
`;
}
fs.writeFileSync(out, text);
console.log("written", bad.length);
