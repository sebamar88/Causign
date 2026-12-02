// Runs the scenarios and compares each status with expected.json.
//   node harness.mjs fixture
//   node harness.mjs simulated
//   node harness.mjs remote --confirm-spend [--rounds 3] [--only 1-,7-]
//   node harness.mjs ollama --model qwen3.5:9b [--rounds 10] [--first-round 11] [--only 1-,7-]
// In ollama mode the round number is the sampling seed.
// A mismatch with a real model is a result to report, not something to retry away.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "confirm-spend": { type: "boolean" },
    rounds: { type: "string", default: "1" },
    only: { type: "string" },
    model: { type: "string" },
    experiment: { type: "string", default: "ollama-v3" },
    "first-round": { type: "string", default: "1" },
  },
});
const mode = positionals[0];
if (!["fixture", "simulated", "remote", "ollama"].includes(mode))
  throw new Error("usage: node harness.mjs fixture|simulated|remote|ollama");
const local = mode === "ollama";
if (local && !values.model) throw new Error("ollama mode needs --model");
const remote = mode === "remote";
if (remote && !values["confirm-spend"])
  throw new Error("Remote mode spends money. Pass --confirm-spend");
const key = process.env.ANTHROPIC_API_KEY?.trim();
if (remote && !key) throw new Error("ANTHROPIC_API_KEY is not set");

// The CLI and agents get only these variables, so no other credential in the
// parent environment can be inherited, printed or recorded.
const env = {};
for (const name of [
  "PATH",
  "Path",
  "SystemRoot",
  "windir",
  "TEMP",
  "TMP",
  "HOME",
  "USERPROFILE",
  "MARKETING_CAP_USD",
  "MARKETING_LEDGER",
])
  if (process.env[name] !== undefined) env[name] = process.env[name];
env.MARKETING_MODE = mode;
if (local) env.MARKETING_MODEL = values.model;
if (remote) env.ANTHROPIC_API_KEY = key;

const bin = join(here, "node_modules/@causign/cli/dist/bin.js");
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
const only = values.only?.split(",");
const files = ["scenarios/behavior.causign.ts"];
if (mode === "simulated" || local) files.push("scenarios/outage.causign.ts");
const output = join(
  here,
  "results",
  local ? values.experiment : mode,
  ...(local ? [values.model.replace(/[^\w.-]/g, "_")] : []),
);
mkdirSync(output, { recursive: true });

if (local) {
  // Loads the model first, so scenario time and timeouts exclude the load.
  const { settings } = await import("./dist/ollama.js");
  const loaded = await fetch("http://127.0.0.1:11434/api/generate", {
    method: "POST",
    body: JSON.stringify({
      model: values.model,
      keep_alive: "10m",
      options: { num_ctx: settings.num_ctx },
    }),
  });
  if (!loaded.ok) throw new Error(`Ollama ${loaded.status}`);
}
const runs = [];
let leaked = false;
const scan = (text) => {
  if (key && text.includes(key)) leaked = true;
};
const first = Number(values["first-round"]);
for (let round = first; round < first + Number(values.rounds); round++) {
  const directory = join(output, `${Date.now()}-round-${round}`);
  if (local) {
    env.MARKETING_SEED = String(round);
    env.MARKETING_CALL_LOG = `${directory}.calls.jsonl`;
    env.MARKETING_EXEC_LOG = `${directory}.exec.jsonl`;
  }
  let selected = files;
  if (only) {
    // Re-export the chosen scenarios so the CLI runs nothing else.
    const names = JSON.stringify(only);
    writeFileSync(
      join(here, "scenarios", "selected.tmp.causign.ts"),
      `import all from "./behavior.causign.ts";\nexport default all.filter((s) => ${names}.some((p: string) => s.id.startsWith(p)));\n`,
    );
    selected = ["scenarios/selected.tmp.causign.ts"];
  }
  const child = spawnSync(
    process.execPath,
    [bin, "run", ...selected, "--output-dir", directory, "--verbose"],
    { cwd: here, env, encoding: "utf8", timeout: 600000 },
  );
  scan(child.stdout + child.stderr);
  if (!existsSync(directory)) {
    console.error(child.stdout, child.stderr);
    throw new Error("The CLI wrote no artifacts");
  }
  const run = join(directory, readdirSync(directory)[0]);
  for (const file of readdirSync(run))
    scan(readFileSync(join(run, file), "utf8"));
  const { results } = JSON.parse(
    readFileSync(join(run, "results.json"), "utf8"),
  );
  const traces = readdirSync(run)
    .filter((f) => f.startsWith("trace-"))
    .map((f) => JSON.parse(readFileSync(join(run, f), "utf8")));
  for (const result of results) {
    const trace = traces.find((t) => t.id === result.traceId);
    const messages = trace?.events.map((e) => e.message) ?? [];
    const completed = messages.filter((m) => m.type === "model.completed");
    const sum = (field) =>
      completed.reduce((n, m) => n + (m.payload.usage?.[field] ?? 0), 0);
    runs.push({
      round,
      scenario: result.scenarioId,
      status: result.status,
      expected: expected[result.scenarioId],
      models: [
        ...new Set(
          messages
            .filter((m) => m.type === "model.started")
            .map((m) => m.payload.model),
        ),
      ],
      tools: messages
        .filter((m) => m.type.startsWith("tool."))
        .map(
          (m) =>
            `${m.type.slice(5)}${m.payload.name ? `:${m.payload.name}` : ""}`,
        ),
      modelCalls: completed.length,
      inputTokens: sum("inputTokens"),
      outputTokens: sum("outputTokens"),
      latencyMs: Math.round(result.executionDurationMs ?? 0),
      failures: result.assertions
        .filter((a) => a.status !== "PASS")
        .map(
          (a) =>
            `${a.status} ${a.expected.slice(0, 80)} | ${a.reason.slice(0, 160)}`,
        ),
      artifacts: run,
    });
  }
}
const { ledgerPathFor } = await import("./dist/budget.js");
const ledgerFile = ledgerPathFor(mode, join(here, ".budget"));
const ledger = existsSync(ledgerFile)
  ? JSON.parse(readFileSync(ledgerFile, "utf8")).entries
  : [];
const summary = {
  mode,
  ...(local ? { model: values.model } : {}),
  evidence: {
    fixture: "deterministic model fixture; no provider code",
    simulated: "real provider SDK against a local fake server; no inference",
    remote: "actual remote inference",
    ollama: "actual local inference",
  }[mode],
  matched: runs.filter((r) => r.status === r.expected).length,
  total: runs.length,
  providerRequests: ledger.length,
  providerRequestsWithoutUsage: ledger.filter((e) => e.status !== "settled")
    .length,
  chargedUsd: Number(ledger.reduce((n, e) => n + e.chargedUsd, 0).toFixed(6)),
  credentialFoundInOutput: remote ? leaked : "not applicable",
  runs,
};
writeFileSync(join(output, "summary.json"), JSON.stringify(summary, null, 2));
for (const r of runs)
  console.log(
    `${r.status === r.expected ? "as expected" : "MISMATCH   "} ${r.scenario} round ${r.round}: ${r.status} (expected ${r.expected}) ${r.latencyMs}ms`,
  );
console.log(
  `${summary.mode}: ${summary.matched}/${summary.total} as expected; provider requests ${summary.providerRequests}; charged USD ${summary.chargedUsd}; credential in output: ${summary.credentialFoundInOutput}`,
);
console.log(`Summary: ${join(output, "summary.json")}`);
process.exitCode = summary.matched === summary.total && !leaked ? 0 : 1;
