// The content queue: one JSON file per post plus its media file, in a folder shared with the
// console. Agents can only add `pending` posts and read the queue. Approving, rejecting and
// publishing happen in the console, which holds the publishing credentials.
//
//   <contentDir>/posts/<id>.json   post record (format version 1, see PostRecord)
//   <contentDir>/media/<id>.<ext>  the image or video, copied from the agent's media output
//   <contentDir>/media/<id>-<n>.<ext>  further carousel images (n = 2..10)
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export const PLATFORMS = ["facebook", "instagram", "tiktok"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const STATUSES = ["pending", "approved", "publishing", "published", "partial", "failed", "rejected"] as const;
export type PostStatus = (typeof STATUSES)[number];

export const FORMATS = ["post", "reel", "story"] as const;
export type Format = (typeof FORMATS)[number];
export const MAX_CAROUSEL = 10; // Instagram's limit for one carousel.

export const MAX_CAPTION = 2200; // Instagram and TikTok caption limit; Facebook allows more.
export const MAX_HASHTAGS = 30; // Instagram limit.
export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;
const MEDIA_TYPES: Record<string, { kind: "image" | "video"; mimeType: string }> = {
  ".jpg": { kind: "image", mimeType: "image/jpeg" },
  ".jpeg": { kind: "image", mimeType: "image/jpeg" },
  ".png": { kind: "image", mimeType: "image/png" },
  ".webp": { kind: "image", mimeType: "image/webp" },
  ".mp4": { kind: "video", mimeType: "video/mp4" },
  ".mov": { kind: "video", mimeType: "video/quicktime" },
};

export type MediaRecord = { file: string; kind: "image" | "video"; mimeType: string; bytes: number };

export type PlatformResult = { status: "published" | "failed"; id?: string; url?: string; error?: string; at: number };

export type PostRecord = {
  v: 1;
  id: string;
  status: PostStatus;
  createdAt: number;
  updatedAt: number;
  platforms: Platform[];
  caption: string;
  captions: Partial<Record<Platform, string>>;
  media: MediaRecord | null;
  /** Feed post (default), Reel (vertical video) or story (24 hours, no caption shown). */
  format?: Format;
  /** Carousel: the images after the first one. */
  more?: MediaRecord[];
  title?: string;
  suggestedAt?: string;
  cardId?: string;
  campaign?: string;
  rationale?: string;
  review?: { at: number; note?: string; decision: "approved" | "rejected" };
  results?: Partial<Record<Platform, PlatformResult>>;
};

export type QueueInput = {
  platforms: string[];
  caption: string;
  captions?: Partial<Record<string, string>>;
  mediaPath?: string;
  mediaPaths?: string[];
  format?: string;
  title?: string;
  suggestedAt?: string;
  cardId?: string;
  campaign?: string;
  rationale?: string;
};

export type StoreOptions = { contentDir: string; mediaRoots: string[]; now?: () => number };

function hashtagCount(text: string): number {
  return (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
}

function checkCaption(text: string, field: string): string {
  const trimmed = text.trim();
  if (trimmed.length > MAX_CAPTION) throw new Error(`${field} is longer than ${MAX_CAPTION} characters.`);
  if (hashtagCount(trimmed) > MAX_HASHTAGS) throw new Error(`${field} has more than ${MAX_HASHTAGS} hashtags (Instagram's limit).`);
  return trimmed;
}

function optionalText(value: string | undefined, field: string, max: number): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (trimmed.length > max) throw new Error(`${field} is longer than ${max} characters.`);
  return trimmed;
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** Resolve the media file, refusing anything outside the configured roots (symlinks included). */
export function resolveMedia(mediaPath: string, mediaRoots: string[]) {
  if (!path.isAbsolute(mediaPath)) throw new Error("mediaPath must be the absolute path the media tool returned.");
  const type = MEDIA_TYPES[path.extname(mediaPath).toLowerCase()];
  if (!type) throw new Error(`Unsupported media type. Use one of: ${Object.keys(MEDIA_TYPES).join(", ")}.`);
  let real: string;
  try {
    real = realpathSync(mediaPath);
  } catch {
    throw new Error(`No file at ${mediaPath}.`);
  }
  const roots = mediaRoots.map((root) => {
    try {
      return realpathSync(root);
    } catch {
      return path.resolve(root);
    }
  });
  if (!roots.some((root) => isInside(real, root))) {
    throw new Error("mediaPath must be a file the image or video tool generated (inside the OpenClaw media folder).");
  }
  const stats = statSync(real);
  if (!stats.isFile()) throw new Error("mediaPath is not a file.");
  if (stats.size === 0) throw new Error("The media file is empty.");
  if (stats.size > MAX_MEDIA_BYTES) throw new Error(`The media file is larger than ${MAX_MEDIA_BYTES / 1024 / 1024} MB.`);
  return { real, bytes: stats.size, ext: path.extname(real).toLowerCase() === ".jpeg" ? ".jpg" : path.extname(real).toLowerCase(), ...type };
}

function writeAtomic(file: string, data: string) {
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export function newPostId(now: number): string {
  return `${new Date(now).toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(5).toString("hex")}`;
}

export function createStore(options: StoreOptions) {
  const now = options.now ?? Date.now;
  const postsDir = path.join(options.contentDir, "posts");
  const mediaDir = path.join(options.contentDir, "media");

  function readPost(file: string): PostRecord | null {
    try {
      const post = JSON.parse(readFileSync(path.join(postsDir, file), "utf8")) as PostRecord;
      return post?.v === 1 && typeof post.id === "string" ? post : null;
    } catch {
      return null;
    }
  }

  return {
    queue(input: QueueInput) {
      const platforms = [...new Set(input.platforms.map((platform) => platform.trim().toLowerCase()))];
      if (platforms.length === 0) throw new Error("Choose at least one platform: facebook, instagram, tiktok.");
      for (const platform of platforms) {
        if (!(PLATFORMS as readonly string[]).includes(platform)) throw new Error(`Unknown platform ${platform}.`);
      }
      const caption = checkCaption(input.caption, "caption");
      const captions: Partial<Record<Platform, string>> = {};
      for (const [platform, text] of Object.entries(input.captions ?? {})) {
        if (!platforms.includes(platform)) throw new Error(`captions.${platform} is set but ${platform} is not in platforms.`);
        if (typeof text === "string" && text.trim() !== "") captions[platform as Platform] = checkCaption(text, `captions.${platform}`);
      }
      for (const platform of platforms) {
        if ((captions[platform as Platform] ?? caption) === "") throw new Error(`The ${platform} caption is empty.`);
      }

      const format = (input.format ?? "post").trim().toLowerCase() as Format;
      if (!(FORMATS as readonly string[]).includes(format)) throw new Error(`format must be one of ${FORMATS.join(", ")}.`);
      const paths = input.mediaPaths?.length ? input.mediaPaths : input.mediaPath ? [input.mediaPath] : [];
      if (input.mediaPath && input.mediaPaths?.length) throw new Error("Give mediaPath for one image or video, or mediaPaths for a carousel, not both.");
      if (paths.length > MAX_CAROUSEL) throw new Error(`A carousel can have at most ${MAX_CAROUSEL} images.`);
      const files = paths.map((file) => resolveMedia(file, options.mediaRoots));
      const media = files[0] ?? null;
      if (!media && platforms.some((platform) => platform !== "facebook")) {
        throw new Error("Instagram and TikTok posts need an image or video (mediaPath).");
      }
      if (platforms.includes("tiktok") && media?.kind !== "video") {
        throw new Error("TikTok posts need a video. Queue images for facebook/instagram only.");
      }
      if (files.length > 1) {
        if (format !== "post") throw new Error("A carousel is a feed post: use format post with mediaPaths.");
        if (files.some((file) => file.kind !== "image")) throw new Error("Carousels take images only.");
        if (platforms.includes("tiktok")) throw new Error("Carousels go to facebook and instagram only.");
      }
      if (format === "reel" && media?.kind !== "video") throw new Error("A reel needs a vertical video (mediaPath from video_generate).");
      if (format === "story") {
        if (!media) throw new Error("A story needs an image or video.");
        if (platforms.includes("tiktok")) throw new Error("Stories go to facebook and instagram only.");
      }
      let suggestedAt: string | undefined;
      if (input.suggestedAt) {
        const time = Date.parse(input.suggestedAt);
        if (Number.isNaN(time)) throw new Error("suggestedAt must be an ISO date-time, e.g. 2026-12-03T18:30:00+05:30.");
        suggestedAt = new Date(time).toISOString();
      }

      const created = now();
      const id = newPostId(created);
      mkdirSync(postsDir, { recursive: true });
      mkdirSync(mediaDir, { recursive: true });
      const records: MediaRecord[] = files.map((file, index) => {
        const name = `${id}${index === 0 ? "" : `-${index + 1}`}${file.ext}`;
        copyFileSync(file.real, path.join(mediaDir, name));
        return { file: name, kind: file.kind, mimeType: file.mimeType, bytes: file.bytes };
      });
      const mediaRecord: PostRecord["media"] = records[0] ?? null;
      const post: PostRecord = {
        v: 1,
        id,
        status: "pending",
        createdAt: created,
        updatedAt: created,
        platforms: platforms as Platform[],
        caption,
        captions,
        media: mediaRecord,
        ...(format !== "post" ? { format } : {}),
        ...(records.length > 1 ? { more: records.slice(1) } : {}),
        ...(optionalText(input.title, "title", 150) ? { title: optionalText(input.title, "title", 150) } : {}),
        ...(suggestedAt ? { suggestedAt } : {}),
        ...(optionalText(input.cardId, "cardId", 100) ? { cardId: optionalText(input.cardId, "cardId", 100) } : {}),
        ...(optionalText(input.campaign, "campaign", 100) ? { campaign: optionalText(input.campaign, "campaign", 100) } : {}),
        ...(optionalText(input.rationale, "rationale", 1000) ? { rationale: optionalText(input.rationale, "rationale", 1000) } : {}),
      };
      writeAtomic(path.join(postsDir, `${id}.json`), `${JSON.stringify(post, null, 2)}\n`);
      return {
        id,
        status: post.status,
        platforms: post.platforms,
        format: records.length > 1 ? "carousel" : format,
        media: mediaRecord ? { kind: mediaRecord.kind, bytes: mediaRecord.bytes, count: records.length } : null,
        next: "Queued for the owner's review in the console (Content page). It is NOT published until they approve it.",
      };
    },

    list(params: { status?: string; limit?: number } = {}) {
      if (params.status && !(STATUSES as readonly string[]).includes(params.status)) {
        throw new Error(`status must be one of ${STATUSES.join(", ")}.`);
      }
      const limit = Math.min(50, Math.max(1, Math.trunc(params.limit ?? 20)));
      let files: string[] = [];
      try {
        files = readdirSync(postsDir).filter((file) => file.endsWith(".json"));
      } catch {
        files = [];
      }
      const posts = files
        .map(readPost)
        .filter((post): post is PostRecord => post !== null && (!params.status || post.status === params.status))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit);
      return {
        posts: posts.map((post) => ({
          id: post.id,
          status: post.status,
          platforms: post.platforms,
          title: post.title ?? null,
          caption: post.caption.slice(0, 280),
          media: post.media?.kind ?? null,
          format: post.more?.length ? "carousel" : (post.format ?? "post"),
          suggestedAt: post.suggestedAt ?? null,
          cardId: post.cardId ?? null,
          campaign: post.campaign ?? null,
          createdAt: new Date(post.createdAt).toISOString(),
          reviewNote: post.review?.note ?? null,
          results: post.results ?? {},
        })),
      };
    },
  };
}
