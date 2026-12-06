import { Type } from "typebox";
import { defineToolPlugin } from "openclaw/plugin-sdk/tool-plugin";
import { createInsights } from "./insights.js";
import { createStore, FORMATS, MAX_CAROUSEL, PLATFORMS, STATUSES } from "./store.js";

type PluginConfig = { contentDir?: string; mediaRoots?: string[] };

function storeFor(config: PluginConfig | undefined) {
  const contentDir = config?.contentDir ?? process.env.ZYQENTRA_CONTENT_DIR;
  if (!contentDir) throw new Error("zyqentra-social needs contentDir in its plugin config (scripts/setup-gateway.mjs sets it).");
  const mediaRoots = config?.mediaRoots?.length ? config.mediaRoots : [process.env.OPENCLAW_STATE_DIR ?? ""].filter(Boolean);
  if (mediaRoots.length === 0) throw new Error("zyqentra-social needs mediaRoots in its plugin config.");
  return createStore({ contentDir, mediaRoots });
}

function insights() {
  return createInsights({
    metaToken: process.env.ZYQENTRA_META_READ_TOKEN,
    pageId: process.env.META_PAGE_ID,
    igUserId: process.env.META_IG_USER_ID,
    tiktokToken: process.env.ZYQENTRA_TIKTOK_READ_TOKEN,
    graphVersion: process.env.META_GRAPH_VERSION,
  });
}

const platform = Type.Union(PLATFORMS.map((name) => Type.Literal(name)));

export default defineToolPlugin({
  id: "zyqentra-social",
  name: "Zyqentra Social",
  description:
    "Queue Facebook, Instagram and TikTok posts for human approval, list the queue, and read post performance. Cannot publish.",
  configSchema: Type.Object({
    contentDir: Type.Optional(Type.String({ description: "Folder shared with the console that holds the post queue." })),
    mediaRoots: Type.Optional(
      Type.Array(Type.String(), { description: "Folders agents may attach media from (the OpenClaw state folder)." }),
    ),
  }),
  tools: (tool) => [
    tool({
      name: "zyqentra_social_queue_post",
      label: "Queue social post",
      description:
        "Put a finished post (caption + generated image or video) in the approval queue. The owner reviews it in the console; " +
        "nothing is published until they approve. TikTok needs a video; Instagram needs an image or video. " +
        "format: post (feed), reel (vertical video) or story (24 hours, Facebook and Instagram). For a carousel give 2-10 images in mediaPaths.",
      workspaceAccess: false,
      parameters: Type.Object({
        platforms: Type.Array(platform, { minItems: 1, maxItems: 3, description: "Where to post." }),
        caption: Type.String({ description: "Default caption (max 2200 chars, max 30 hashtags)." }),
        captions: Type.Optional(
          Type.Object(
            {
              facebook: Type.Optional(Type.String()),
              instagram: Type.Optional(Type.String()),
              tiktok: Type.Optional(Type.String()),
            },
            { description: "Per-platform caption overrides." },
          ),
        ),
        mediaPath: Type.Optional(
          Type.String({ description: "Absolute path of the image/video that image_generate or video_generate produced." }),
        ),
        mediaPaths: Type.Optional(
          Type.Array(Type.String(), { minItems: 2, maxItems: MAX_CAROUSEL, description: "Carousel: absolute paths of 2-10 generated images, in order. Use instead of mediaPath." }),
        ),
        format: Type.Optional(Type.Union(FORMATS.map((name) => Type.Literal(name)), { description: "post (default), reel or story." })),
        title: Type.Optional(Type.String({ description: "Short internal title for the queue, e.g. 'ZyoraERP billing reel #2'." })),
        suggestedAt: Type.Optional(Type.String({ description: "Suggested publish time, ISO 8601 with offset (Asia/Colombo is +05:30). The owner can approve now and have it published at this time." })),
        cardId: Type.Optional(Type.String({ description: "Workboard card id this post belongs to." })),
        campaign: Type.Optional(Type.String({ description: "Campaign name from the strategist's plan." })),
        rationale: Type.Optional(Type.String({ description: "One line: why this post, for this audience, now." })),
      }),
      execute: (params, config) => storeFor(config).queue(params),
    }),
    tool({
      name: "zyqentra_social_list_posts",
      label: "List social posts",
      description:
        "List queued and past posts, newest first, with status (pending, approved, published, partial, failed, rejected), " +
        "the owner's review note and the published links.",
      workspaceAccess: false,
      parameters: Type.Object({
        status: Type.Optional(Type.Union(STATUSES.map((name) => Type.Literal(name)))),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, description: "Default 20." })),
      }),
      execute: (params, config) => storeFor(config).list(params),
    }),
    tool({
      name: "zyqentra_social_insights",
      label: "Social insights",
      description:
        "Recent posts on the company's Facebook Page, Instagram or TikTok with reactions, comments, shares, reach and views. Read-only.",
      workspaceAccess: false,
      parameters: Type.Object({
        platform,
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 25, description: "Default 10." })),
      }),
      execute: async (params) => {
        const limit = params.limit ?? 10;
        const client = insights();
        if (params.platform === "facebook") return { platform: "facebook", posts: await client.facebook(limit) };
        if (params.platform === "instagram") return { platform: "instagram", ...(await client.instagram(limit)) };
        return { platform: "tiktok", posts: await client.tiktok(limit) };
      },
    }),
  ],
});
