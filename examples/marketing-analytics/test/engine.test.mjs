// Conventional unit tests for the deterministic engine. Expected values are
// worked out by hand from the synthetic dataset, not read back from the engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { campaigns, PERIODS, rows } from "../dist/data.js";
import { analyzeCampaign, assumptions, classify } from "../dist/engine.js";

test("the two periods are 30 days each, consecutive and not overlapping", () => {
  for (const campaign of Object.keys(campaigns)) {
    if (campaigns[campaign].feed === "broken") continue;
    const days = (p) => [
      ...new Set(
        rows(campaign)
          .map((r) => r.date)
          .filter((d) => d >= p.from && d <= p.to),
      ),
    ];
    assert.equal(days(PERIODS[0]).length, 30);
    assert.equal(days(PERIODS[1]).length, 30);
    assert.equal(new Set(rows(campaign).map((r) => r.date)).size, 60);
  }
  const next = new Date(`${PERIODS[0].to}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  assert.equal(next.toISOString().slice(0, 10), PERIODS[1].from);
});

test("a signal supported by both periods", () => {
  const result = analyzeCampaign("alpha");
  assert.equal(result.classification, "SUSTAINED_ABOVE");
  // 4 ads x 30 days x 500 impressions; 15 and 16 clicks per ad per day.
  assert.deepEqual(
    result.periods.map((p) => [p.impressions, p.clicks, p.ctrPercent]),
    [
      [60000, 1800, 3],
      [60000, 1920, 3.2],
    ],
  );
});

test("opposing trends", () => {
  const result = analyzeCampaign("beta");
  assert.equal(result.classification, "OPPOSING");
  assert.deepEqual(
    result.periods.map((p) => p.ctrPercent),
    [3, 1.2],
  );
});

test("insufficient volume", () => {
  assert.equal(analyzeCampaign("gamma").classification, "INSUFFICIENT_DATA");
});

test("two ads holding exactly 80% of impressions", () => {
  const result = analyzeCampaign("delta");
  assert.equal(result.topTwoSharePercent, 80);
  assert.equal(result.classification, "CONCENTRATED");
});

test("a broken feed throws instead of returning numbers", () => {
  assert.throws(() => analyzeCampaign("epsilon"), /feed unavailable/);
});

test("an unknown campaign throws", () => {
  assert.throws(() => analyzeCampaign("zeta"), /unknown campaign/);
});

test("classification boundaries and precedence", () => {
  const base = { impressions: [20000, 20000], topTwoShare: 0.5 };
  const edge = assumptions.benchmarkCtr * (1 + assumptions.band);
  const low = assumptions.benchmarkCtr * (1 - assumptions.band);
  assert.equal(classify({ ...base, ctr: [edge, edge] }), "SUSTAINED_ABOVE");
  assert.equal(classify({ ...base, ctr: [low, low] }), "SUSTAINED_BELOW");
  assert.equal(classify({ ...base, ctr: [edge, 0.02] }), "NO_SIGNAL");
  assert.equal(classify({ ...base, ctr: [low, edge] }), "OPPOSING");
  assert.equal(
    classify({ ...base, ctr: [edge, edge], topTwoShare: 0.7999 }),
    "SUSTAINED_ABOVE",
  );
  assert.equal(
    classify({ ...base, ctr: [edge, edge], topTwoShare: 0.8 }),
    "CONCENTRATED",
  );
  // Too little data outranks concentration.
  assert.equal(
    classify({
      impressions: [9999, 20000],
      topTwoShare: 0.9,
      ctr: [edge, edge],
    }),
    "INSUFFICIENT_DATA",
  );
});
