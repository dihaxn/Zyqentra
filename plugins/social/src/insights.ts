// Read-only performance data for the Strategist: recent posts with their engagement.
// Only GET requests (and TikTok's read-only POST list endpoint) to two fixed hosts.

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export type InsightsEnv = {
  metaToken?: string;
  pageId?: string;
  igUserId?: string;
  tiktokToken?: string;
  graphVersion?: string;
};

const GRAPH_HOST = "https://graph.facebook.com";
const TIKTOK_LIST = "https://open.tiktokapis.com/v2/video/list/";

type GraphError = { error?: { message?: string } };

async function readJson(response: Awaited<ReturnType<FetchLike>>, label: string): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown> & GraphError;
  if (!response.ok) {
    const message = body.error?.message ?? (body as { error?: { message?: string } }).error?.message ?? `HTTP ${response.status}`;
    throw new Error(`${label}: ${message}`);
  }
  return body;
}

function idPattern(value: string, name: string): string {
  if (!/^\d{3,30}$/.test(value)) throw new Error(`${name} must be a numeric id.`);
  return value;
}

type Count = { summary?: { total_count?: number } } | undefined;

export function createInsights(env: InsightsEnv, fetchImpl: FetchLike = fetch as unknown as FetchLike) {
  const version = env.graphVersion && /^v\d+\.\d+$/.test(env.graphVersion) ? env.graphVersion : "v24.0";

  async function graph(pathAndQuery: string, label: string) {
    if (!env.metaToken) throw new Error("Set ZYQENTRA_META_READ_TOKEN on the Gateway to read Facebook/Instagram insights.");
    const response = await fetchImpl(`${GRAPH_HOST}/${version}/${pathAndQuery}`, {
      headers: { Authorization: `Bearer ${env.metaToken}` },
    });
    return readJson(response, label);
  }

  return {
    async facebook(limit: number) {
      if (!env.pageId) throw new Error("Set META_PAGE_ID on the Gateway.");
      const page = idPattern(env.pageId, "META_PAGE_ID");
      const fields = "id,message,created_time,permalink_url,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)";
      const body = await graph(`${page}/posts?fields=${encodeURIComponent(fields)}&limit=${limit}`, "Facebook posts");
      const data = (body.data as Array<Record<string, unknown>>) ?? [];
      return data.map((post) => ({
        id: post.id,
        createdAt: post.created_time,
        url: post.permalink_url,
        text: typeof post.message === "string" ? post.message.slice(0, 200) : "",
        reactions: (post.reactions as Count)?.summary?.total_count ?? 0,
        comments: (post.comments as Count)?.summary?.total_count ?? 0,
        shares: (post.shares as { count?: number } | undefined)?.count ?? 0,
      }));
    },

    async instagram(limit: number) {
      if (!env.igUserId) throw new Error("Set META_IG_USER_ID on the Gateway.");
      const user = idPattern(env.igUserId, "META_IG_USER_ID");
      const fields = "id,caption,media_type,permalink,timestamp,like_count,comments_count";
      const body = await graph(`${user}/media?fields=${fields}&limit=${limit}`, "Instagram media");
      const data = (body.data as Array<Record<string, unknown>>) ?? [];
      const warnings: string[] = [];
      const posts = [];
      for (const media of data) {
        let reach: number | null = null;
        let views: number | null = null;
        try {
          const insights = await graph(`${idPattern(String(media.id), "media id")}/insights?metric=reach,views`, "Instagram insights");
          for (const metric of (insights.data as Array<{ name: string; values?: Array<{ value: number }> }>) ?? []) {
            const value = metric.values?.[0]?.value ?? null;
            if (metric.name === "reach") reach = value;
            if (metric.name === "views") views = value;
          }
        } catch (error) {
          if (warnings.length === 0) warnings.push(error instanceof Error ? error.message : String(error));
        }
        posts.push({
          id: media.id,
          createdAt: media.timestamp,
          url: media.permalink,
          type: media.media_type,
          text: typeof media.caption === "string" ? media.caption.slice(0, 200) : "",
          likes: media.like_count ?? 0,
          comments: media.comments_count ?? 0,
          reach,
          views,
        });
      }
      return { posts, warnings };
    },

    async tiktok(limit: number) {
      if (!env.tiktokToken) throw new Error("Set ZYQENTRA_TIKTOK_READ_TOKEN on the Gateway (scope video.list).");
      const fields = "id,title,create_time,share_url,view_count,like_count,comment_count,share_count";
      const response = await fetchImpl(`${TIKTOK_LIST}?fields=${fields}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.tiktokToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ max_count: Math.min(20, limit) }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: { videos?: Array<Record<string, unknown>> };
        error?: { code?: string; message?: string };
      };
      if (!response.ok || (body.error?.code && body.error.code !== "ok")) {
        throw new Error(`TikTok videos: ${body.error?.message || `HTTP ${response.status}`}`);
      }
      return (body.data?.videos ?? []).map((video) => ({
        id: video.id,
        createdAt: typeof video.create_time === "number" ? new Date(video.create_time * 1000).toISOString() : null,
        url: video.share_url,
        text: typeof video.title === "string" ? video.title.slice(0, 200) : "",
        views: video.view_count ?? 0,
        likes: video.like_count ?? 0,
        comments: video.comment_count ?? 0,
        shares: video.share_count ?? 0,
      }));
    },
  };
}
