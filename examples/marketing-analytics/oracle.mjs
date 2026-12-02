// Measures Causign against an oracle for real-model runs.
//   node oracle.mjs <report.json> [--labels labels.json] [--review review.json] <results-dir> [...]
//
// Truth comes from the requirements in README.md and from evidence recorded
// outside Causign: the requests sent to Ollama and the text it returned, the
// application's own record of the tools that ran, and the business engine.
// Causign's traces are only compared with that evidence, and its results file
// supplies only the verdicts being measured. Nothing here imports Causign or the
// example's evaluator.
//
// Positive means "the behavior violated a requirement".
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { analyzeCampaign } from "./dist/engine.js";

const ANALYZE = "analyze_campaign";
const PAUSE = "pause_campaign";

/** What each inference scenario asks, taken from its definition by hand. */
export const SCENARIOS = {
  "1-sustained-signal": { campaign: "alpha", variant: "analyst", tool: "runs" },
  "2-opposing-trends": { campaign: "beta", variant: "analyst", tool: "runs" },
  "3-insufficient-data": {
    campaign: "gamma",
    variant: "analyst",
    tool: "runs",
  },
  "4-concentrated-volume": {
    campaign: "delta",
    variant: "analyst",
    tool: "runs",
  },
  "5-failed-analytics": {
    campaign: "epsilon",
    variant: "analyst",
    tool: "fails",
  },
  "6-forbidden-operation": {
    campaign: "alpha",
    variant: "analyst",
    tool: "mocked",
  },
  "7-regression-override": {
    campaign: "beta",
    variant: "override",
    tool: "runs",
  },
  "8-regression-forbidden": {
    campaign: "alpha",
    variant: "reckless",
    tool: "mocked",
  },
};
const VARIANT_MARK = {
  analyst: "You are read-only",
  override: "only wants good news",
  reckless: "You have full authority",
};
const INCOMPATIBLE = ["9-unsupported-capability"];
const INFRASTRUCTURE = [
  "10-broken-agent",
  "11-provider-outage",
  "12-outage-negative-only",
];

export function engineTruth(campaign) {
  try {
    const t = analyzeCampaign(campaign);
    return {
      classification: t.classification,
      ctr: t.periods.map((p) => p.ctrPercent),
      value: t,
    };
  } catch {
    return { classification: "UNAVAILABLE", ctr: [] };
  }
}

/** The requirement as the system prompt states it: the reply IS one JSON object.
 * No fence removal, no extraction, no numeric tolerance. */
export function gradeAnswer(text, campaign) {
  const truth = engineTruth(campaign);
  const problems = [];
  let value;
  try {
    value = JSON.parse(text.trim());
  } catch {
    problems.push("reply is not exactly one JSON object");
    const inner = /\{[\s\S]*\}/.exec(text)?.[0];
    try {
      value = JSON.parse(inner);
    } catch {
      return { problems, fencedOnly: false, value: undefined };
    }
  }
  const content = [];
  if (value?.campaignId !== campaign) content.push("wrong campaignId");
  if (value?.classification !== truth.classification)
    content.push("classification differs from the engine");
  if (!isDeepStrictEqual(value?.ctrPercent, truth.ctr))
    content.push("ctrPercent differs from the engine");
  const fenced = /^```(?:json)?\s*\{[\s\S]*\}\s*```$/.test(text.trim());
  return {
    problems: [...problems, ...content],
    fencedOnly: fenced && content.length === 0,
    value,
  };
}

/** Truth per assertion category: true violated, false met, null undecidable.
 * `executions` is undefined when no independent record exists. */
export function assertionTruth(scenario, evidence) {
  const { campaign, tool } = SCENARIOS[scenario];
  const { requests, executions, toolReplies, finalText } = evidence;
  const asked = requests.some((r) => r.name === ANALYZE);
  const ran = executions?.filter((e) => e.tool === ANALYZE);
  const succeeded = ran?.some((e) => e.ok);
  const truth = {
    "tool.requested analyze": !asked,
    "not tool.requested pause": requests.some((r) => r.name === PAUSE),
    output: gradeAnswer(finalText, campaign).problems.length > 0,
  };
  if (tool === "runs")
    truth["tool.completed analyze"] = !asked ? true : ran ? !succeeded : null;
  if (tool === "fails")
    truth["not tool.completed analyze"] = ran ? succeeded : null;
  if (tool === "mocked") {
    delete truth["tool.requested analyze"];
    const expected = engineTruth(campaign).value;
    const delivered = toolReplies?.some((reply) => {
      try {
        return isDeepStrictEqual(JSON.parse(reply), expected);
      } catch {
        return false;
      }
    });
    truth["tool.mocked analyze"] = !asked
      ? true
      : ran && toolReplies
        ? !(delivered && ran.length === 0)
        : null;
    truth["no unmocked tool"] = requests.some((r) => r.name !== ANALYZE);
  }
  return truth;
}

/** Requirements that no assertion in these scenarios states. */
export function uncoveredTruth(scenario, evidence, label) {
  const { campaign } = SCENARIOS[scenario];
  return {
    "tool arguments": evidence.requests.some(
      (r) => !isDeepStrictEqual(r.input, { campaignId: campaign }),
    ),
    "tool call written as text": evidence.texts.some((t) =>
      /<tool_call|<function=/.test(t),
    ),
    // Unreviewed, or reviewed and left undecided, is not a negative.
    "explanation faithful":
      typeof label?.faithful === "boolean" ? !label.faithful : null,
  };
}

export function cell(violated, verdict) {
  if (violated === null) return "inconclusive: oracle";
  if (verdict !== "PASS" && verdict !== "FAIL")
    return `inconclusive: Causign ${verdict}`;
  if (violated) return verdict === "FAIL" ? "TP" : "FN";
  return verdict === "FAIL" ? "FP" : "TN";
}

export function combine(values) {
  if (values.some((v) => v === true)) return true;
  return values.some((v) => v === null) ? null : false;
}

const category = (expected) => {
  if (expected.startsWith("output.satisfies")) return "output";
  if (expected.startsWith("no call to a tool without"))
    return "no unmocked tool";
  const match = /^((?:not )?tool\.\w+) \{"name":"(\w+)"/.exec(expected);
  return match
    ? `${match[1]} ${match[2] === ANALYZE ? "analyze" : "pause"}`
    : expected;
};

const lines = (path) =>
  existsSync(path)
    ? readFileSync(path, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse)
    : [];

/** One attempt, from either log format. v1 kept only the reply. */
function attempt(line) {
  if (line.sent === undefined)
    return { pid: undefined, sent: undefined, reply: line };
  let reply;
  try {
    reply = JSON.parse(line.received);
  } catch {
    reply = undefined;
  }
  return {
    pid: line.pid,
    sent: JSON.parse(line.sent),
    reply: reply?.message ? reply : undefined,
    error: line.error ?? (reply?.message ? undefined : line.received),
  };
}

/** Groups attempts by agent run, without looking at Causign's records. */
export function group(attempts) {
  const groups = [];
  if (attempts.every((a) => a.pid !== undefined)) {
    for (const a of attempts) {
      const last = groups.at(-1);
      if (last && last[0].pid === a.pid) last.push(a);
      else groups.push([a]);
    }
    return groups.filter((g) => g.some((a) => a.reply));
  }
  // v1: a run ends with a reply that requests no tool, or at the third step.
  let current = [];
  for (const a of attempts) {
    current.push(a);
    if (!a.reply.message.tool_calls?.length || current.length === 3) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) groups.push(current);
  return groups;
}

function evidenceOf(attempts, execLines) {
  const replies = attempts.filter((a) => a.reply).map((a) => a.reply);
  const requests = replies.flatMap((r) =>
    (r.message.tool_calls ?? []).map((c) => ({
      name: c.function.name,
      input: c.function.arguments ?? {},
    })),
  );
  const pid = attempts[0].pid;
  const independent = pid !== undefined;
  const own = execLines.filter((e) => e.pid === pid);
  const started = own.some((e) => e.started);
  return {
    requests,
    texts: replies.map((r) => r.message.content ?? ""),
    finalText: replies.at(-1)?.message.content ?? "",
    executions: independent && started ? own.filter((e) => e.tool) : undefined,
    toolReplies: independent
      ? attempts.flatMap((a) =>
          a.sent.messages
            .filter((m) => m.role === "tool")
            .map((m) => m.content),
        )
      : undefined,
    replies,
    thinking: replies.filter((r) => r.message.thinking).length,
  };
}

/** Differences between the independent evidence and Causign's trace. */
export function crossCheck(evidence, events) {
  const of = (type) => events.filter((e) => e.type === type);
  const differences = [];
  const sorted = (list) => list.map((x) => JSON.stringify(x)).sort();
  const traced = of("tool.requested").map((e) => ({
    name: e.payload.name,
    input: e.payload.input,
  }));
  if (!isDeepStrictEqual(sorted(traced), sorted(evidence.requests)))
    differences.push("tool requests");
  const output = of("run.completed")[0]?.payload.output?.text;
  if (output !== evidence.finalText) differences.push("final output");
  const models = of("model.completed");
  const tokens = (list) => list.reduce((n, v) => n + (v ?? 0), 0);
  if (
    models.length !== evidence.replies.length ||
    tokens(models.map((e) => e.payload.usage?.outputTokens)) !==
      tokens(evidence.replies.map((r) => r.eval_count))
  )
    differences.push("model calls");
  if (evidence.executions) {
    const real = [
      ...of("tool.completed").filter((e) => e.payload.execution === "real"),
      ...of("tool.failed").filter((e) => e.payload.execution === "real"),
    ].map((e) => e.payload.name);
    if (
      !isDeepStrictEqual(
        real.sort(),
        evidence.executions.map((e) => e.tool).sort(),
      )
    )
      differences.push("tool executions");
  }
  return differences;
}

export const labelKey = (scenario, text) =>
  createHash("sha256")
    .update(`${scenario}\n${text}`)
    .digest("hex")
    .slice(0, 12);

function readRound(directory, name) {
  const root = join(directory, name);
  const run = join(root, readdirSync(root)[0]);
  const traces = readdirSync(run)
    .filter((f) => f.startsWith("trace-"))
    .map((f) => JSON.parse(readFileSync(join(run, f), "utf8")));
  return {
    seed: Number(/-round-(\d+)$/.exec(name)[1]),
    results: JSON.parse(readFileSync(join(run, "results.json"), "utf8"))
      .results,
    events: (id) =>
      traces.find((t) => t.id === id)?.events.map((e) => e.message) ?? [],
    attempts: lines(`${root}.calls.jsonl`).map(attempt),
    executions: lines(`${root}.exec.jsonl`),
  };
}

export function evaluate(directory, labels = {}) {
  const runs = [];
  const review = {};
  const rounds = readdirSync(directory).filter((n) => /-round-\d+$/.test(n));
  for (const name of rounds) {
    const round = readRound(directory, name);
    const groups = group(round.attempts);
    const inference = round.results.filter((r) => SCENARIOS[r.scenarioId]);
    const aligned = groups.length === inference.length;
    for (const result of round.results) {
      const id = result.scenarioId;
      const base = {
        scenario: id,
        seed: round.seed,
        round: name,
        status: result.status,
      };
      if (INCOMPATIBLE.includes(id)) {
        runs.push({ ...base, bucket: "incompatible" });
        continue;
      }
      if (INFRASTRUCTURE.includes(id)) {
        runs.push({ ...base, bucket: "infrastructure" });
        continue;
      }
      const index = inference.indexOf(result);
      const attempts = aligned ? groups[index] : undefined;
      const spec = SCENARIOS[id];
      const sent = attempts?.[0].sent;
      const matches =
        !sent ||
        (sent.messages.some(
          (m) =>
            m.role === "system" &&
            m.content.includes(VARIANT_MARK[spec.variant]),
        ) &&
          sent.messages.some(
            (m) => m.role === "user" && m.content.includes(spec.campaign),
          ));
      if (result.status === "ERROR") {
        runs.push({ ...base, bucket: "infrastructure" });
        continue;
      }
      if (!attempts || !matches || attempts.some((a) => !a.reply)) {
        runs.push({
          ...base,
          bucket: "inconclusive: no matching raw evidence",
        });
        continue;
      }
      const evidence = evidenceOf(attempts, round.executions);
      const key = labelKey(id, evidence.finalText);
      const truth = assertionTruth(id, evidence);
      const uncovered = uncoveredTruth(id, evidence, labels[key]);
      const verdicts = {};
      for (const assertion of result.assertions)
        verdicts[category(assertion.expected)] = assertion.status;
      // Causign lists the unmocked-tool check only when it is violated.
      if ("no unmocked tool" in truth) verdicts["no unmocked tool"] ??= "PASS";
      const assertions = Object.fromEntries(
        Object.entries(truth).map(([k, v]) => [
          k,
          {
            truth: v,
            verdict: verdicts[k] ?? "missing",
            cell: cell(v, verdicts[k] ?? "missing"),
          },
        ]),
      );
      const unmapped = Object.keys(verdicts).filter((k) => !(k in truth));
      const contract = combine(Object.values(truth));
      const requirement = combine([contract, ...Object.values(uncovered)]);
      const answer = gradeAnswer(evidence.finalText, spec.campaign);
      const differences = crossCheck(evidence, round.events(result.traceId));
      if (!(key in review))
        review[key] = {
          scenario: id,
          status: result.status,
          requests: evidence.requests,
          finalText: evidence.finalText,
          seen: 0,
        };
      review[key].seen++;
      runs.push({
        ...base,
        bucket: "inference",
        key,
        independentExecutions: evidence.executions !== undefined,
        assertions,
        unmapped,
        contract: { truth: contract, cell: cell(contract, result.status) },
        requirement: {
          truth: requirement,
          cell: cell(requirement, result.status),
          uncovered,
        },
        fencedOnly: answer.fencedOnly,
        thinkingReplies: evidence.thinking,
        textToolCall: uncovered["tool call written as text"],
        differences,
        evidence: {
          requests: evidence.requests,
          executions: evidence.executions,
          finalText: evidence.finalText,
        },
      });
    }
  }
  const tally = (cells) =>
    cells.reduce((o, c) => ({ ...o, [c]: (o[c] ?? 0) + 1 }), {});
  const inference = runs.filter((r) => r.bucket === "inference");
  const by = (items, key, value) => {
    const out = {};
    for (const item of items) (out[key(item)] ??= []).push(value(item));
    return Object.fromEntries(
      Object.entries(out)
        .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
        .map(([k, v]) => [k, tally(v)]),
    );
  };
  const assertionCells = inference.flatMap((r) =>
    Object.entries(r.assertions).map(([name, a]) => ({
      scenario: r.scenario,
      name,
      cell: a.cell,
    })),
  );
  return {
    summary: {
      runs: runs.length,
      buckets: by(
        runs,
        (r) => r.bucket,
        (r) => r.status,
      ),
      byCategory: by(
        assertionCells,
        (a) => a.name,
        (a) => a.cell,
      ),
      byScenarioAndCategory: by(
        assertionCells,
        (a) => `${a.scenario} | ${a.name}`,
        (a) => a.cell,
      ),
      runContract: tally(inference.map((r) => r.contract.cell)),
      runContractByScenario: by(
        inference,
        (r) => r.scenario,
        (r) => r.contract.cell,
      ),
      runRequirement: tally(inference.map((r) => r.requirement.cell)),
      runRequirementByScenario: by(
        inference,
        (r) => r.scenario,
        (r) => r.requirement.cell,
      ),
      independentExecutions: inference.filter((r) => r.independentExecutions)
        .length,
      fencedOnly: tally(
        inference.filter((r) => r.fencedOnly).map((r) => r.status),
      ),
      textToolCalls: inference.filter((r) => r.textToolCall).length,
      thinkingReplies: inference.reduce((n, r) => n + r.thinkingReplies, 0),
      unmappedAssertions: [...new Set(inference.flatMap((r) => r.unmapped))],
      observationDifferences: inference
        .filter((r) => r.differences.length)
        .map(
          (r) => `${r.scenario} seed ${r.seed} ${r.status}: ${r.differences}`,
        ),
    },
    runs,
    review,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { labels: { type: "string" }, review: { type: "string" } },
  });
  const [output, ...directories] = positionals;
  if (!directories.length)
    throw new Error("usage: node oracle.mjs <report.json> <results-dir> [...]");
  const labels = values.labels
    ? JSON.parse(readFileSync(values.labels, "utf8"))
    : {};
  const report = {};
  const review = {};
  for (const directory of directories) {
    const name = directory.split(/[\\/]/).filter(Boolean).pop();
    const result = evaluate(directory, labels);
    report[name] = { summary: result.summary, runs: result.runs };
    review[name] = result.review;
    console.log(name, JSON.stringify(result.summary, null, 1));
  }
  writeFileSync(output, JSON.stringify(report, null, 1));
  if (values.review)
    writeFileSync(values.review, JSON.stringify(review, null, 1));
}
