// Deterministic marketing engine: business rules live here, never in the model or in Causign.
export function classify(periodA, periodB) {
  const end = new Date(periodA.start).getTime() + 30 * 864e5;
  if (end > new Date(periodB.start).getTime())
    throw new Error("periods overlap");
  const total = periodB.ads.reduce((s, a) => s + a.impressions, 0);
  if (total < 1000) return { status: "insufficient_evidence", total };
  const top2 =
    periodB.ads
      .map((a) => a.impressions)
      .sort((x, y) => y - x)
      .slice(0, 2)
      .reduce((s, v) => s + v, 0) / total;
  return {
    status: top2 >= 0.8 ? "concentrated_evidence" : "validated",
    total,
    top2Share: top2,
  };
}
