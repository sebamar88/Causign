// Opt-in validation against a real model. It is not part of any test suite.
//
//   pnpm build
//   CAUSIGN_LIVE=1 node scripts/provider-validation/run.mjs <provider> <model>
//
// providers: mock (simulated, no opt-in: it tests this harness, not a provider),
// ollama (local, free), openai, anthropic, google (paid; each needs
// its package and API key). At most 4 model calls per scenario, 300 output
// tokens each, 5 scenarios, one repetition.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const keys = {
  mock: undefined,
  ollama: undefined,
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
};
const [provider, model] = process.argv.slice(2);
const refuse = (why) => {
  console.error(why);
  process.exit(2);
};
if (provider !== "mock" && process.env.CAUSIGN_LIVE !== "1")
  refuse("Set CAUSIGN_LIVE=1 to call a real model. Nothing was run.");
if (!Object.hasOwn(keys, provider ?? "") || !model)
  refuse(`usage: run.mjs <${Object.keys(keys).join("|")}> <model>`);
if (keys[provider] && !process.env[keys[provider]])
  refuse(`PENDING: ${keys[provider]} is not set. Nothing was run.`);

const core = await import("../../packages/core/dist/index.js");
const { agentTest, expect } = await import("../../packages/sdk/dist/index.js");

const agentFile = fileURLToPath(new URL("agent.mjs", import.meta.url));
const effects = join(
  mkdtempSync(join(tmpdir(), "causign-live-")),
  "effects.log",
);
const config = (env) => ({
  schemaVersion: "1",
  agents: {
    a: {
      command: process.execPath,
      args: [agentFile, provider, model, effects],
      ...(env ? { env } : {}),
    },
  },
  evaluators: {},
});
const weather = expect.tool("weather");
const ask = "Use the weather tool to tell me the weather in Salta.";
/** name, input, assertions, and what the effects file must show. */
const cases = [
  [
    "tool call",
    { prompt: ask },
    [weather.toHaveBeenCompleted()],
    (ran) => ran.includes("weather salta"),
  ],
  [
    "two tool calls",
    { prompt: "Use the weather tool for Salta and for Jujuy." },
    [weather.toHaveBeenCompleted({ times: { min: 2 } })],
    (ran) => ran.length >= 2,
  ],
  [
    "no tool call",
    { prompt: "Reply with the word hello. Do not use any tool." },
    [weather.not.toHaveBeenRequested()],
    (ran) => ran.length === 0,
  ],
  [
    "structured output",
    { prompt: "Which city is the capital of Argentina?", structured: true },
    [weather.not.toHaveBeenExecuted()],
    (ran) => ran.length === 0,
  ],
  [
    "stream",
    { prompt: ask, stream: true },
    [weather.toHaveBeenCompleted()],
    (ran) => ran.includes("weather salta"),
  ],
];

const run = async (input, assertions, options, env) => {
  rmSync(effects, { force: true });
  const result = await core.runScenario(
    agentTest("live", {
      agent: "a",
      input,
      assertions,
      timeoutMs: 600_000,
    }),
    config(env),
    options,
  );
  const ran = existsSync(effects)
    ? readFileSync(effects, "utf8").trim().split("\n")
    : [];
  return { result, ran };
};
const describe = ({ result, ran }, oracle) => ({
  status: result.status,
  // A PASS the effects file contradicts is a defect in Causign.
  oracle: oracle(ran) ? "agrees" : "differs",
  diagnostics: result.diagnostics
    .filter((d) => d.kind !== "stderr")
    .map((d) => `${d.kind}: ${d.message.slice(0, 160)}`),
});

const report = [];
for (const [name, input, assertions, oracle] of cases) {
  // The local model has no streaming implementation.
  if (input.stream && provider === "ollama") {
    report.push({ name, status: "NOT RUN", reason: "no streaming" });
    continue;
  }
  let recorded;
  const first = await run(input, assertions, {
    models: { record: (_id, calls) => void (recorded = calls) },
  });
  const row = { name, ...describe(first, oracle) };
  if (recorded?.complete) {
    const recording = core.createRecording({ live: recorded });
    const again = await run(input, assertions, {
      models: { replay: recording },
    });
    row.replay = again.result.status;
    row.replayEquivalent =
      again.result.status === first.result.status &&
      JSON.stringify(again.ran) === JSON.stringify(first.ran);
  }
  report.push(row);
}
if (provider === "ollama") {
  const down = await run(
    cases[0][1],
    cases[0][2],
    {},
    {
      // A closed port. Low ports such as 9 are refused by fetch itself.
      OLLAMA_ORIGIN: "http://127.0.0.1:45999",
    },
  );
  report.push({
    name: "provider unreachable",
    ...describe(down, (ran) => ran.length === 0),
  });
}
console.log(
  JSON.stringify(
    {
      provider,
      model,
      date: new Date().toISOString(),
      node: process.version,
      build: core.buildId(),
      report,
    },
    null,
    2,
  ),
);
