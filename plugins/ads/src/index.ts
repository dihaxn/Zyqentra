import { Type } from "typebox";
import { defineToolPlugin } from "openclaw/plugin-sdk/tool-plugin";
import { PERIODS, createAdsInsights } from "./insights.js";
import { BOOST_PLATFORMS, DESTINATIONS, GENDERS, KINDS, MAX_DAYS, STATUSES, createProposals } from "./proposals.js";

type PluginConfig = { contentDir?: string };

function proposalsFor(config: PluginConfig | undefined) {
  const contentDir = config?.contentDir ?? process.env.ZYQENTRA_CONTENT_DIR;
  if (!contentDir) throw new Error("zyqentra-ads needs contentDir in its plugin config (scripts/setup-gateway.mjs sets it).");
  return createProposals({ contentDir });
}

const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((value) => Type.Literal(value)));

export default defineToolPlugin({
  id: "zyqentra-ads",
  name: "Zyqentra Ads",
  description: "Propose Meta ad campaigns and post boosts for human approval, list proposals and read ad results. Cannot spend or launch anything.",
  configSchema: Type.Object({
    contentDir: Type.Optional(Type.String({ description: "Folder shared with the console that holds the proposals and the post queue." })),
  }),
  tools: (tool) => [
    tool({
      name: "zyqentra_ads_propose",
      label: "Propose an ad",
      description:
        "Propose a paid campaign for the owner to approve in the console. Nothing runs and nothing is spent until they approve. " +
        "kind=boost promotes a post that is already published; kind=messages makes an ad that opens a WhatsApp, Messenger or " +
        "Instagram chat; kind=traffic makes an ad that opens a web page; kind=pause asks to pause a running campaign. " +
        "Budgets must fit the owner's caps (see zyqentra_ads_list).",
      workspaceAccess: false,
      parameters: Type.Object({
        kind: literals(KINDS),
        name: Type.String({ description: "Short campaign name, e.g. 'Boost: billing reel, shop owners'." }),
        rationale: Type.String({ description: "Why this, for this audience, now. The owner reads this before approving." }),
        expected: Type.Optional(Type.String({ description: "The result you expect, as a range, e.g. '15-30 chats at LKR 150-300 each (estimate)'." })),
        postId: Type.Optional(Type.String({ description: "Queued post to promote or to take the image and text from. Required unless kind=pause." })),
        platform: Type.Optional(literals(BOOST_PLATFORMS)),
        destination: Type.Optional(literals(DESTINATIONS)),
        link: Type.Optional(Type.String({ description: "kind=traffic: the https page the ad opens." })),
        headline: Type.Optional(Type.String({ description: "Ad headline, max 60 characters (messages and traffic)." })),
        primaryText: Type.Optional(Type.String({ description: "Ad text. Default: the post's caption." })),
        countries: Type.Optional(Type.Array(Type.String(), { maxItems: 5, description: 'Two-letter country codes. Default ["LK"].' })),
        ageMin: Type.Optional(Type.Integer({ minimum: 18, maximum: 65, description: "Default 21." })),
        ageMax: Type.Optional(Type.Integer({ minimum: 18, maximum: 65, description: "Default 55." })),
        genders: Type.Optional(literals(GENDERS)),
        dailyBudget: Type.Optional(Type.Number({ exclusiveMinimum: 0, description: "Per day, in the currency zyqentra_ads_list reports." })),
        days: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_DAYS, description: "How many days it runs. Every campaign has an end date." })),
        targetId: Type.Optional(Type.String({ description: "kind=pause: the proposal id of the running campaign." })),
        cardId: Type.Optional(Type.String({ description: "Workboard card id this belongs to." })),
      }),
      execute: (params, config) => proposalsFor(config).propose(params),
    }),
    tool({
      name: "zyqentra_ads_list",
      label: "List ad proposals",
      description:
        "List ad proposals, newest first, with status (pending, creating, active, paused, ended, failed, rejected), the owner's " +
        "review note and saved results, plus the budget caps and how much of this month's cap is already committed.",
      workspaceAccess: false,
      parameters: Type.Object({
        status: Type.Optional(literals(STATUSES)),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, description: "Default 20." })),
      }),
      execute: (params, config) => proposalsFor(config).list(params),
    }),
    tool({
      name: "zyqentra_ads_insights",
      label: "Ad results",
      description:
        "Results per campaign from the company's Meta ad account: spend, reach, impressions, clicks, chats started and cost per result. Read-only.",
      workspaceAccess: false,
      parameters: Type.Object({
        period: Type.Optional(literals(PERIODS)),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, description: "Default 25." })),
      }),
      execute: ({ period, limit }) =>
        createAdsInsights({
          token: process.env.ZYQENTRA_META_READ_TOKEN,
          adAccountId: process.env.META_AD_ACCOUNT_ID,
          graphVersion: process.env.META_GRAPH_VERSION,
        }).campaigns(period, limit),
    }),
  ],
});
