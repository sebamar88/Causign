import test from "node:test";
import assert from "node:assert/strict";
import { classify } from "./engine.mjs";
const a = { start: "2026-01-01", ads: [{ impressions: 5000 }] };
const b = (ads, start = "2026-01-31") => ({
  start,
  ads: ads.map((i) => ({ impressions: i })),
});
test("two ads at exactly 80% is concentrated", () =>
  assert.equal(
    classify(a, b([400, 400, 100, 100])).status,
    "concentrated_evidence",
  ));
test("below 80% validated", () =>
  assert.equal(classify(a, b([399, 400, 101, 100])).status, "validated"));
test("small sample insufficient", () =>
  assert.equal(classify(a, b([10, 10])).status, "insufficient_evidence"));
test("overlap rejected", () =>
  assert.throws(() => classify(a, b([1], "2026-01-30"))));
