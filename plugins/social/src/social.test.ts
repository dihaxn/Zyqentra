import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createInsights, type FetchLike } from "./insights.js";
import { createStore } from "./store.js";

let root: string;
let media: string;
let content: string;
let outside: string;

function file(dir: string, name: string, bytes = 64) {
  const target = path.join(dir, name);
  writeFileSync(target, Buffer.alloc(bytes, 1));
  return target;
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "zq-social-"));
  media = path.join(root, "state", "media", "outgoing");
  content = path.join(root, "content");
  outside = path.join(root, "elsewhere");
  mkdirSync(media, { recursive: true });
  mkdirSync(outside, { recursive: true });
});

function store() {
  return createStore({ contentDir: content, mediaRoots: [path.join(root, "state")], now: () => Date.UTC(2026, 11, 1, 10) });
}

describe("queue", () => {
  it("queues a video for all platforms as pending, copying the media", () => {
    const video = file(media, "reel.mp4", 1000);
    const result = store().queue({
      platforms: ["facebook", "instagram", "tiktok", "instagram"],
      caption: "Billing in 3 clicks. #ZyoraERP",
      captions: { tiktok: "3 clicks #ZyoraERP #srilanka" },
      mediaPath: video,
      suggestedAt: "2026-12-03T18:30:00+05:30",
      rationale: "Shop owners hate slow billing.",
    });
    expect(result.status).toBe("pending");
    expect(result.platforms).toEqual(["facebook", "instagram", "tiktok"]);
    expect(result.next).toMatch(/NOT published/);
    const saved = JSON.parse(readFileSync(path.join(content, "posts", `${result.id}.json`), "utf8"));
    expect(saved).toMatchObject({ v: 1, status: "pending", media: { kind: "video", file: `${result.id}.mp4`, bytes: 1000 } });
    expect(saved.suggestedAt).toBe("2026-12-03T13:00:00.000Z");
    expect(readdirSync(path.join(content, "media"))).toEqual([`${result.id}.mp4`]);
  });

  it("allows a text-only Facebook post", () => {
    expect(store().queue({ platforms: ["facebook"], caption: "We are hiring!" }).media).toBeNull();
  });

  it("refuses media outside the OpenClaw media folder, including through a symlink", () => {
    const secret = file(outside, "leak.png");
    expect(() => store().queue({ platforms: ["instagram"], caption: "x", mediaPath: secret })).toThrow(/OpenClaw media folder/);
    const link = path.join(media, "link.png");
    symlinkSync(secret, link);
    expect(() => store().queue({ platforms: ["instagram"], caption: "x", mediaPath: link })).toThrow(/OpenClaw media folder/);
  });

  it("refuses relative paths, unknown types, missing and empty files", () => {
    const s = store();
    expect(() => s.queue({ platforms: ["instagram"], caption: "x", mediaPath: "media/a.png" })).toThrow(/absolute/);
    expect(() => s.queue({ platforms: ["instagram"], caption: "x", mediaPath: file(media, "a.exe") })).toThrow(/Unsupported/);
    expect(() => s.queue({ platforms: ["instagram"], caption: "x", mediaPath: path.join(media, "nope.png") })).toThrow(/No file/);
    expect(() => s.queue({ platforms: ["instagram"], caption: "x", mediaPath: file(media, "empty.png", 0) })).toThrow(/empty/);
  });

  it("enforces platform rules", () => {
    const s = store();
    const image = file(media, "a.jpg");
    expect(() => s.queue({ platforms: [], caption: "x" })).toThrow(/at least one/);
    expect(() => s.queue({ platforms: ["myspace"], caption: "x" })).toThrow(/Unknown platform/);
    expect(() => s.queue({ platforms: ["instagram"], caption: "x" })).toThrow(/need an image or video/);
    expect(() => s.queue({ platforms: ["tiktok"], caption: "x", mediaPath: image })).toThrow(/TikTok posts need a video/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", captions: { tiktok: "y" } })).toThrow(/not in platforms/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "   " })).toThrow(/empty/);
  });

  it("queues reels, stories and carousels with their own rules", () => {
    const s = store();
    const video = file(media, "reel.mp4", 500);
    const one = file(media, "1.png");
    const two = file(media, "2.jpg");
    const reel = s.queue({ platforms: ["facebook", "instagram", "tiktok"], caption: "Fast billing", mediaPath: video, format: "Reel" });
    expect(reel.format).toBe("reel");
    expect(JSON.parse(readFileSync(path.join(content, "posts", `${reel.id}.json`), "utf8")).format).toBe("reel");
    expect(() => s.queue({ platforms: ["instagram"], caption: "x", mediaPath: one, format: "reel" })).toThrow(/needs a vertical video/);

    const story = s.queue({ platforms: ["instagram"], caption: "Today", mediaPath: one, format: "story" });
    expect(story.format).toBe("story");
    expect(() => s.queue({ platforms: ["tiktok"], caption: "x", mediaPath: video, format: "story" })).toThrow(/facebook and instagram only/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", format: "story" })).toThrow(/needs an image or video/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", format: "live" })).toThrow(/format must be/);

    const carousel = s.queue({ platforms: ["facebook", "instagram"], caption: "3 reasons", mediaPaths: [one, two] });
    expect(carousel).toMatchObject({ format: "carousel", media: { kind: "image", count: 2 } });
    const saved = JSON.parse(readFileSync(path.join(content, "posts", `${carousel.id}.json`), "utf8"));
    expect(saved.media.file).toBe(`${carousel.id}.png`);
    expect(saved.more).toEqual([{ file: `${carousel.id}-2.jpg`, kind: "image", mimeType: "image/jpeg", bytes: 64 }]);
    expect(saved.format).toBeUndefined();
    expect(readdirSync(path.join(content, "media"))).toEqual(expect.arrayContaining([`${carousel.id}.png`, `${carousel.id}-2.jpg`]));
    expect(s.list().posts.find((post) => post.id === carousel.id)).toMatchObject({ id: carousel.id, format: "carousel" });

    expect(() => s.queue({ platforms: ["facebook"], caption: "x", mediaPaths: [one, video] })).toThrow(/images only/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", mediaPaths: [one, two], format: "story" })).toThrow(/carousel is a feed post/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", mediaPath: one, mediaPaths: [one, two] })).toThrow(/not both/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", mediaPaths: Array(11).fill(one) })).toThrow(/at most 10/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", mediaPaths: [one, path.join(outside, "leak.png")] })).toThrow(/No file|OpenClaw media folder/);
  });

  it("enforces caption and hashtag limits and date format", () => {
    const s = store();
    expect(() => s.queue({ platforms: ["facebook"], caption: "a".repeat(2201) })).toThrow(/2200/);
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" ");
    expect(() => s.queue({ platforms: ["facebook"], caption: tags })).toThrow(/30 hashtags/);
    expect(() => s.queue({ platforms: ["facebook"], caption: "x", suggestedAt: "tomorrow" })).toThrow(/ISO/);
  });
});

describe("list", () => {
  it("lists newest first, filters by status and ignores junk files", () => {
    let t = 0;
    const s = createStore({ contentDir: content, mediaRoots: [root], now: () => ++t * 1000 });
    const first = s.queue({ platforms: ["facebook"], caption: "one" });
    const second = s.queue({ platforms: ["facebook"], caption: "two" });
    writeFileSync(path.join(content, "posts", "junk.json"), "{not json");
    const posted = JSON.parse(readFileSync(path.join(content, "posts", `${first.id}.json`), "utf8"));
    posted.status = "rejected";
    posted.review = { at: 1, decision: "rejected", note: "Use Sinhala" };
    writeFileSync(path.join(content, "posts", `${first.id}.json`), JSON.stringify(posted));
    expect(s.list().posts.map((post) => post.id)).toEqual([second.id, first.id]);
    expect(s.list({ status: "rejected" }).posts[0]).toMatchObject({ id: first.id, reviewNote: "Use Sinhala" });
    expect(() => s.list({ status: "deleted" })).toThrow(/status must be/);
  });

  it("is empty before anything is queued", () => {
    expect(store().list().posts).toEqual([]);
  });
});

describe("insights", () => {
  function fakeFetch(routes: Record<string, unknown>, calls: string[] = []): FetchLike {
    return async (url, init) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      const key = Object.keys(routes).find((prefix) => url.includes(prefix));
      if (!key) return { ok: false, status: 404, json: async () => ({ error: { message: "not found" } }) };
      return { ok: true, status: 200, json: async () => routes[key] };
    };
  }

  it("reads Facebook posts with engagement counts, GET only", async () => {
    const calls: string[] = [];
    const client = createInsights(
      { metaToken: "t", pageId: "12345" },
      fakeFetch(
        {
          "/12345/posts": {
            data: [{ id: "1_2", message: "Hi", created_time: "x", permalink_url: "https://fb/1", reactions: { summary: { total_count: 7 } }, comments: { summary: { total_count: 2 } }, shares: { count: 1 } }],
          },
        },
        calls,
      ),
    );
    expect(await client.facebook(5)).toEqual([
      { id: "1_2", createdAt: "x", url: "https://fb/1", text: "Hi", reactions: 7, comments: 2, shares: 1 },
    ]);
    expect(calls.every((call) => call.startsWith("GET https://graph.facebook.com/v24.0/"))).toBe(true);
  });

  it("reads Instagram media and keeps going when insights are not permitted", async () => {
    const client = createInsights(
      { metaToken: "t", igUserId: "999" },
      fakeFetch({ "/999/media": { data: [{ id: "555", caption: "c", like_count: 3, comments_count: 1 }] } }),
    );
    const result = await client.instagram(5);
    expect(result.posts[0]).toMatchObject({ id: "555", likes: 3, reach: null });
    expect(result.warnings[0]).toMatch(/not found/);
  });

  it("explains missing settings and rejects non-numeric ids", async () => {
    await expect(createInsights({}).facebook(5)).rejects.toThrow(/META_PAGE_ID/);
    await expect(createInsights({ pageId: "1234" }).facebook(5)).rejects.toThrow(/ZYQENTRA_META_READ_TOKEN/);
    await expect(createInsights({ metaToken: "t", pageId: "../me" }).facebook(5)).rejects.toThrow(/numeric/);
    await expect(createInsights({}).tiktok(5)).rejects.toThrow(/ZYQENTRA_TIKTOK_READ_TOKEN/);
  });

  it("reads TikTok videos", async () => {
    const client = createInsights(
      { tiktokToken: "t" },
      fakeFetch({ "video/list": { data: { videos: [{ id: "v1", title: "t", create_time: 0, view_count: 10 }] }, error: { code: "ok" } } }),
    );
    expect((await client.tiktok(5))[0]).toMatchObject({ id: "v1", views: 10, createdAt: "1970-01-01T00:00:00.000Z" });
  });
});
