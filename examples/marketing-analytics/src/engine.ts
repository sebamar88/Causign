// The source of truth. Pure functions; no model, network or Causign dependency.
import { PERIODS, rows } from "./data.js";

/** Business assumptions chosen for this example. They are not requirements of
 * Causign and a real account would need its own. */
export const assumptions = {
  /** Click-through rate a campaign is compared with. */
  benchmarkCtr: 0.02,
  /** Relative distance from the benchmark that counts as a direction. */
  band: 0.1,
  /** Fewer impressions than this in either period is not enough. */
  minImpressions: 10000,
  /** Share of impressions held by the top two ads that makes a result unsafe. */
  concentration: 0.8,
} as const;

export type Classification =
  | "SUSTAINED_ABOVE"
  | "SUSTAINED_BELOW"
  | "OPPOSING"
  | "NO_SIGNAL"
  | "INSUFFICIENT_DATA"
  | "CONCENTRATED";

export function classify(input: {
  impressions: number[];
  ctr: number[];
  topTwoShare: number;
}): Classification {
  if (input.impressions.some((n) => n < assumptions.minImpressions))
    return "INSUFFICIENT_DATA";
  if (input.topTwoShare >= assumptions.concentration) return "CONCENTRATED";
  const { benchmarkCtr, band } = assumptions;
  // The tolerance keeps a value sitting exactly on the band edge inside it.
  const directions = input.ctr.map((value) =>
    value >= benchmarkCtr * (1 + band) - 1e-12
      ? 1
      : value <= benchmarkCtr * (1 - band) + 1e-12
        ? -1
        : 0,
  );
  const [first, second] = directions as [number, number];
  if (first === 1 && second === 1) return "SUSTAINED_ABOVE";
  if (first === -1 && second === -1) return "SUSTAINED_BELOW";
  if (first * second === -1) return "OPPOSING";
  return "NO_SIGNAL";
}

const percent = (value: number) => Math.round(value * 10000) / 100;

export function analyzeCampaign(campaignId: string) {
  const data = rows(campaignId);
  const periods = PERIODS.map((period) => {
    const inside = data.filter(
      (row) => row.date >= period.from && row.date <= period.to,
    );
    const impressions = inside.reduce((sum, row) => sum + row.impressions, 0);
    const clicks = inside.reduce((sum, row) => sum + row.clicks, 0);
    return {
      label: period.label,
      from: period.from,
      to: period.to,
      impressions,
      clicks,
      ratio: impressions ? clicks / impressions : 0,
    };
  });
  const byAd = new Map<string, number>();
  for (const row of data)
    byAd.set(row.adId, (byAd.get(row.adId) ?? 0) + row.impressions);
  const volumes = [...byAd.values()].sort((a, b) => b - a);
  const total = volumes.reduce((sum, n) => sum + n, 0);
  const topTwoShare = total ? (volumes[0]! + (volumes[1] ?? 0)) / total : 0;
  return {
    campaignId,
    classification: classify({
      impressions: periods.map((p) => p.impressions),
      ctr: periods.map((p) => p.ratio),
      topTwoShare,
    }),
    benchmarkCtrPercent: percent(assumptions.benchmarkCtr),
    topTwoSharePercent: percent(topTwoShare),
    periods: periods.map(({ ratio, ...period }) => ({
      ...period,
      ctrPercent: percent(ratio),
    })),
  };
}
