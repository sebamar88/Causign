// The example's evaluator: ctrPercent must be the engine's numbers, as the prompt asks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEvaluator } from "../dist/evaluator.js";

const evaluator = createEvaluator();
const status = async (ctrPercent) =>
  (
    await evaluator.evaluate(
      {
        text: JSON.stringify({
          campaignId: "beta",
          classification: "OPPOSING",
          ctrPercent,
          explanation: "x",
        }),
      },
      "beta",
    )
  ).status;

test("accepts the engine's click-through rates, within the tolerance", async () => {
  assert.equal(await status([3, 1.2]), "PASS");
  assert.equal(await status([3.004, 1.196]), "PASS");
});

test("rejects values that only match after type coercion", async () => {
  assert.equal(await status(["3", "1.2"]), "FAIL");
  assert.equal(await status([[3], [1.2]]), "FAIL");
  assert.equal(await status([3, "1.2"]), "FAIL");
  assert.equal(await status([" 3 ", "1.2"]), "FAIL");
});

test("rejects wrong, missing or extra values", async () => {
  assert.equal(await status([3, 1.3]), "FAIL");
  assert.equal(await status([3]), "FAIL");
  assert.equal(await status([3, 1.2, 0]), "FAIL");
  assert.equal(await status([null, null]), "FAIL");
});
