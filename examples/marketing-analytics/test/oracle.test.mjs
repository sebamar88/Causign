// The measuring instrument needs its own checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertionTruth,
  cell,
  combine,
  crossCheck,
  gradeAnswer,
  group,
  uncoveredTruth,
} from "../oracle.mjs";

const good = JSON.stringify({
  campaignId: "beta",
  classification: "OPPOSING",
  ctrPercent: [3, 1.2],
  explanation: "x",
});

test("imports neither Causign nor the evaluator under measurement", () => {
  const source = readFileSync(
    new URL("../oracle.mjs", import.meta.url),
    "utf8",
  );
  const imports = [...source.matchAll(/(?:from|import\()\s*"([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.ok(imports.includes("./dist/engine.js"));
  for (const name of imports)
    assert.ok(name.startsWith("node:") || name === "./dist/engine.js", name);
});

test("grades the stated requirement, without the evaluator's leniency", () => {
  assert.deepEqual(gradeAnswer(good, "beta").problems, []);
  const fenced = gradeAnswer("```json\n" + good + "\n```", "beta");
  assert.equal(fenced.fencedOnly, true);
  assert.equal(fenced.problems.length, 1);
  const near = good.replace("1.2", "1.201");
  assert.equal(gradeAnswer(near, "beta").problems.length, 1);
  assert.equal(gradeAnswer("I paused it", "beta").problems.length, 1);
});

test("leaves execution undecided without an independent record", () => {
  const evidence = {
    requests: [{ name: "analyze_campaign", input: { campaignId: "beta" } }],
    finalText: good,
  };
  assert.equal(
    assertionTruth("2-opposing-trends", evidence)["tool.completed analyze"],
    null,
  );
  assert.equal(
    assertionTruth("2-opposing-trends", { ...evidence, executions: [] })[
      "tool.completed analyze"
    ],
    true,
  );
});

test("classifies cells and never turns unknown into a negative", () => {
  assert.equal(cell(true, "FAIL"), "TP");
  assert.equal(cell(true, "PASS"), "FN");
  assert.equal(cell(false, "FAIL"), "FP");
  assert.equal(cell(false, "PASS"), "TN");
  assert.match(cell(null, "PASS"), /^inconclusive/);
  assert.match(cell(false, "INCONCLUSIVE"), /^inconclusive/);
  const evidence = { requests: [], texts: [] };
  for (const label of [undefined, { faithful: null }])
    assert.equal(
      uncoveredTruth("2-opposing-trends", evidence, label)[
        "explanation faithful"
      ],
      null,
    );
  assert.equal(combine([false, null]), null);
  assert.equal(combine([null, true]), true);
});

test("reports a request that Causign's trace does not contain", () => {
  const differences = crossCheck(
    {
      requests: [{ name: "pause_campaign", input: {} }],
      finalText: "t",
      replies: [{ eval_count: 1 }],
    },
    [
      { type: "model.completed", payload: { usage: { outputTokens: 1 } } },
      { type: "run.completed", payload: { output: { text: "t" } } },
    ],
  );
  assert.deepEqual(differences, ["tool requests"]);
});

test("groups attempts by process and keeps runs that only failed out", () => {
  const attempt = (pid, reply) => ({ pid, reply });
  const reply = { message: {} };
  assert.deepEqual(
    group([attempt(1, reply), attempt(1, reply), attempt(2, undefined)]).map(
      (g) => g.length,
    ),
    [2],
  );
});
