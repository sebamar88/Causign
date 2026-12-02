// Synthetic advertising data. Nothing here comes from a real account.

export const PERIODS = [
  { label: "previous", from: "2026-09-01", to: "2026-09-30" },
  { label: "current", from: "2026-10-01", to: "2026-10-30" },
] as const;

export interface Row {
  date: string;
  adId: string;
  impressions: number;
  clicks: number;
}

/** Daily impressions per ad, and daily clicks per ad in each period. */
interface Campaign {
  feed: "ok" | "broken";
  ads: { id: string; impressions: number; clicks: [number, number] }[];
}

const even = (impressions: number, clicks: [number, number]): Campaign => ({
  feed: "ok",
  ads: ["a1", "a2", "a3", "a4"].map((id) => ({ id, impressions, clicks })),
});

export const campaigns: Record<string, Campaign> = {
  alpha: even(500, [15, 16]),
  beta: even(500, [15, 6]),
  gamma: even(20, [1, 1]),
  // Two ads carry 400 + 400 of 1000 daily impressions: exactly 80%.
  delta: {
    feed: "ok",
    ads: [
      { id: "a1", impressions: 400, clicks: [12, 12] },
      { id: "a2", impressions: 400, clicks: [12, 12] },
      { id: "a3", impressions: 100, clicks: [3, 3] },
      { id: "a4", impressions: 100, clicks: [3, 3] },
    ],
  },
  epsilon: { feed: "broken", ads: [] },
};

export function rows(campaignId: string): Row[] {
  if (!Object.hasOwn(campaigns, campaignId))
    throw new Error(`unknown campaign: ${campaignId}`);
  const campaign = campaigns[campaignId]!;
  if (campaign.feed === "broken")
    throw new Error(`analytics feed unavailable for ${campaignId}`);
  return PERIODS.flatMap((period, index) =>
    Array.from({ length: 30 }, (_, day) => {
      const date = new Date(`${period.from}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + day);
      return campaign.ads.map((ad) => ({
        date: date.toISOString().slice(0, 10),
        adId: ad.id,
        impressions: ad.impressions,
        clicks: ad.clicks[index]!,
      }));
    }).flat(),
  );
}
