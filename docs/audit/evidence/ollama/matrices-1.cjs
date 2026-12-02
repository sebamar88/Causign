// Confusion matrices per model, scenario and assertion category, from v2.
const fs = require("fs");
const report = require("./v2-report.json");
const out = process.argv[2];
const kinds = ["TP", "TN", "FP", "FN", "inconclusive"];
const row = (cells) =>
  kinds.map((k) => cells.filter((c) => c.startsWith(k)).length).join(" | ");
let text = `# Confusion matrices, experiment ollama-v2

Positive means the behavior violated a requirement. Infrastructure and incompatible runs are not in these tables: per model, scenario 9 gave 10 \`INCOMPATIBLE\`, scenario 10 gave 10 \`ERROR\`, scenarios 11 and 12 gave 20 \`FAIL\`.
`;
const head = "| TP | TN | FP | FN | Inconclusive |\n";
const rule = "| --: | --: | --: | --: | --: |\n";
for (const [model, d] of Object.entries(report)) {
  const runs = d.runs.filter((r) => r.bucket === "inference");
  const scenarios = [...new Set(runs.map((r) => r.scenario))].sort();
  for (const [title, field] of [
    ["Run level, declared contract", "contract"],
    ["Run level, all requirements", "requirement"],
  ]) {
    text += `\n## ${model}: ${title}\n\n| Scenario ${head}| --- ${rule}`;
    for (const s of scenarios)
      text += `| ${s} | ${row(runs.filter((r) => r.scenario === s).map((r) => r[field].cell))} |\n`;
    text += `| total | ${row(runs.map((r) => r[field].cell))} |\n`;
  }
  text += `\n## ${model}: per scenario and assertion\n\n| Scenario | Assertion ${head}| --- | --- ${rule}`;
  for (const s of scenarios) {
    const own = runs.filter((r) => r.scenario === s);
    for (const name of Object.keys(own[0].assertions))
      text += `| ${s} | ${name} | ${row(own.map((r) => r.assertions[name].cell))} |\n`;
  }
}
fs.writeFileSync(out, text);
console.log("ok");
