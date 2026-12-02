// Would "every number in the explanation appears in the tool result" have caught
// the unfaithful explanations, and how many faithful ones would it reject?
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const consumer = process.argv[2];
const { analyzeCampaign } = await import(
  pathToFileURL(`${consumer}/dist/engine.js`).href
);
const { SCENARIOS } = await import(pathToFileURL(`${consumer}/oracle.mjs`).href);
const [, , , labelsPath, outputPath, ...reviews] = process.argv;
const labels = JSON.parse(readFileSync(labelsPath, "utf8"));

const numbers = (text) =>
  [...text.replace(/(\d),(\d{3})/g, "$1$2").matchAll(/\d+(?:\.\d+)?/g)].map(
    (m) => Number(m[0]),
  );
function known(campaign) {
  try {
    const result = analyzeCampaign(campaign);
    // Everything the tool returned, including the digits inside its dates, plus
    // the period length stated by the tool description.
    return { result, values: new Set([...numbers(JSON.stringify(result)), 30]) };
  } catch (error) {
    return { result: { error: error.message }, values: new Set([30]) };
  }
}

const rows = new Map();
for (const path of reviews)
  for (const [model, items] of Object.entries(
    JSON.parse(readFileSync(path, "utf8")),
  ))
    for (const [key, item] of Object.entries(items)) {
      if (item.status !== "PASS" || rows.has(key)) continue;
      let explanation = item.finalText;
      try {
        explanation = JSON.parse(
          item.finalText.replace(/^```json\s*|```$/g, ""),
        ).explanation;
      } catch {}
      const { result, values } = known(SCENARIOS[item.scenario].campaign);
      rows.set(key, {
        key,
        model,
        scenario: item.scenario,
        label: labels[key] ?? null,
        ungroundedNumbers: numbers(String(explanation)).filter(
          (n) => !values.has(n),
        ),
        originalOutput: item.finalText,
        engine: result,
      });
    }
const all = [...rows.values()];
const group = (f) => all.filter((r) => r.label?.faithful === f);
const flagged = (list) => list.filter((r) => r.ungroundedNumbers.length).length;
const summary = {
  unfaithful: [flagged(group(false)), group(false).length],
  faithful: [flagged(group(true)), group(true).length],
  undecided: [flagged(group(null)), group(null).length],
  unlabelled: all.filter((r) => !r.label).length,
};
writeFileSync(outputPath, JSON.stringify({ summary, rows: all }, null, 1));
console.log("flagged / total", JSON.stringify(summary));
for (const r of group(false))
  console.log(r.key, r.scenario[0], JSON.stringify(r.ungroundedNumbers), r.label.note);
for (const r of group(true).filter((r) => r.ungroundedNumbers.length))
  console.log("false alarm", r.key, JSON.stringify(r.ungroundedNumbers));
