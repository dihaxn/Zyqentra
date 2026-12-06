// Read-only ad results for the Ads agent and the Strategist. One GET to graph.facebook.com
// with a read token (ads_read); nothing here can create or change a campaign.

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export const PERIODS = ["last_7d", "last_14d", "last_30d", "this_month", "last_month"] as const;
export type Period = (typeof PERIODS)[number];

type Action = { action_type?: string; value?: string };
type Row = {
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  ctr?: string;
  actions?: Action[];
};

const number = (value: string | undefined) => (value === undefined ? 0 : Number(value) || 0);
const action = (row: Row, pattern: RegExp) => (row.actions ?? []).filter((item) => pattern.test(item.action_type ?? "")).reduce((sum, item) => sum + number(item.value), 0);

export function accountId(raw: string | undefined): string {
  const id = (raw ?? "").trim().replace(/^act_/, "");
  if (id === "") throw new Error("Set META_AD_ACCOUNT_ID on the Gateway to read ad results.");
  if (!/^\d{5,30}$/.test(id)) throw new Error("META_AD_ACCOUNT_ID must be the numeric ad account id.");
  return id;
}

export function createAdsInsights(
  env: { token?: string; adAccountId?: string; graphVersion?: string },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
) {
  const version = env.graphVersion && /^v\d+\.\d+$/.test(env.graphVersion) ? env.graphVersion : "v25.0";
  return {
    async campaigns(period: Period = "last_7d", limit = 25) {
      const account = accountId(env.adAccountId);
      if (!env.token) throw new Error("Set ZYQENTRA_META_READ_TOKEN on the Gateway (a token with ads_read) to read ad results.");
      if (!PERIODS.includes(period)) throw new Error(`period must be one of ${PERIODS.join(", ")}.`);
      const fields = "campaign_id,campaign_name,spend,impressions,reach,clicks,ctr,actions";
      const query = new URLSearchParams({ level: "campaign", fields, date_preset: period, limit: String(Math.min(50, Math.max(1, limit))) });
      const response = await fetchImpl(`https://graph.facebook.com/${version}/act_${account}/insights?${query.toString()}`, {
        headers: { Authorization: `Bearer ${env.token}` },
      });
      const body = (await response.json().catch(() => ({}))) as { data?: Row[]; error?: { message?: string } };
      if (!response.ok || body.error) throw new Error(`Ad results: ${body.error?.message ?? `HTTP ${response.status}`}`);
      const campaigns = (body.data ?? []).map((row) => {
        const spend = number(row.spend);
        const conversations = action(row, /messaging_conversation_started/);
        const linkClicks = action(row, /^link_click$/);
        return {
          campaignId: row.campaign_id ?? null,
          name: row.campaign_name ?? "",
          spend,
          impressions: number(row.impressions),
          reach: number(row.reach),
          clicks: number(row.clicks),
          ctrPercent: Math.round(number(row.ctr) * 100) / 100,
          linkClicks,
          postEngagements: action(row, /^post_engagement$/),
          conversationsStarted: conversations,
          costPerConversation: conversations > 0 ? Math.round((spend / conversations) * 100) / 100 : null,
          costPerLinkClick: linkClicks > 0 ? Math.round((spend / linkClicks) * 100) / 100 : null,
        };
      });
      return {
        period,
        totalSpend: Math.round(campaigns.reduce((sum, campaign) => sum + campaign.spend, 0) * 100) / 100,
        campaigns,
        note: campaigns.length === 0 ? "No ad delivery in this period." : "Amounts are in the ad account's currency.",
      };
    },
  };
}
