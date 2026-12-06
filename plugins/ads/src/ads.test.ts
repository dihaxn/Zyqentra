import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { accountId, createAdsInsights, type FetchLike } from "./insights.js";
import { committedThisMonth, createProposals, monthKey, type Proposal } from "./proposals.js";

let content: string;
const NOW = Date.UTC(2026, 11, 6, 10);
const IMAGE_POST = "20261201-0123456789";
const VIDEO_POST = "20261202-0123456789";

function writePost(id: string, post: Record<string, unknown>) {
  writeFileSync(path.join(content, "posts", `${id}.json`), JSON.stringify({ v: 1, id, ...post }));
}

beforeEach(() => {
  content = mkdtempSync(path.join(os.tmpdir(), "zq-ads-"));
  mkdirSync(path.join(content, "posts"));
  writePost(IMAGE_POST, { status: "published", platforms: ["facebook", "instagram"], media: { kind: "image" }, results: { facebook: { status: "published", id: "1_2" } } });
  writePost(VIDEO_POST, { status: "pending", platforms: ["tiktok"], media: { kind: "video" } });
});

const store = (now = NOW) => createProposals({ contentDir: content, now: () => now });
const boost = { kind: "boost", name: "Boost billing post", rationale: "Top post this week.", postId: IMAGE_POST, dailyBudget: 1000, days: 5 };

function saved(id: string): Proposal {
  return JSON.parse(readFileSync(path.join(content, "ads", `${id}.json`), "utf8")) as Proposal;
}

function setStatus(id: string, patch: Partial<Proposal>) {
  writeFileSync(path.join(content, "ads", `${id}.json`), JSON.stringify({ ...saved(id), ...patch }));
}

describe("proposing", () => {
  it("queues a boost as pending with defaults and a total, and never anything else", () => {
    const result = store().propose(boost);
    expect(result).toMatchObject({ status: "pending", kind: "boost", budget: { currency: "LKR", daily: 1000, days: 5, total: 5000 } });
    expect(result.next).toMatch(/Nothing is running/);
    expect(saved(result.id)).toMatchObject({
      v: 1,
      status: "pending",
      platform: "facebook",
      postId: IMAGE_POST,
      audience: { countries: ["LK"], ageMin: 21, ageMax: 55, genders: "all" },
    });
    expect(readdirSync(path.join(content, "ads"))).toEqual([`${result.id}.json`]);
  });

  it("only boosts a post that is published on that platform", () => {
    expect(() => store().propose({ ...boost, platform: "instagram" })).toThrow(/not published on instagram/);
    expect(() => store().propose({ ...boost, postId: "20260101-aaaaaaaaaa" })).toThrow(/No queued post/);
    expect(() => store().propose({ ...boost, postId: "../../etc/passwd" })).toThrow(/postId must be/);
  });

  it("makes message and traffic ads from an image post", () => {
    const chat = store().propose({ ...boost, kind: "messages", destination: "WhatsApp", headline: "Chat with us" });
    expect(saved(chat.id)).toMatchObject({ kind: "messages", destination: "whatsapp", headline: "Chat with us" });
    const visit = store().propose({ ...boost, kind: "traffic", link: "https://zyoraerp.com/pricing" });
    expect(saved(visit.id).link).toBe("https://zyoraerp.com/pricing");
    expect(() => store().propose({ ...boost, kind: "messages", destination: "telegram" })).toThrow(/destination must be/);
    expect(() => store().propose({ ...boost, kind: "traffic", link: "http://zyoraerp.com" })).toThrow(/https/);
    expect(() => store().propose({ ...boost, kind: "traffic", link: "https://user:pw@zyoraerp.com" })).toThrow(/plain https/);
    expect(() => store().propose({ ...boost, kind: "messages", destination: "messenger", postId: VIDEO_POST })).toThrow(/need a post with an image/);
  });

  it("refuses budgets over the daily or monthly cap", () => {
    expect(() => store().propose({ ...boost, dailyBudget: 1501 })).toThrow(/over the owner's cap of LKR 1500/);
    expect(() => store().propose({ ...boost, days: 31 })).toThrow(/between 1 and 30/);
    expect(() => store().propose({ ...boost, dailyBudget: 0 })).toThrow(/positive amount/);
    expect(() => store().propose({ ...boost, dailyBudget: 1500, days: 14 })).toThrow(/only LKR 20000 is left/);
    // Pending proposals do not count; approved ones do.
    const first = store().propose({ ...boost, dailyBudget: 1500, days: 10 });
    expect(() => store().propose({ ...boost, dailyBudget: 1500, days: 10 })).not.toThrow();
    setStatus(first.id, { status: "active", approvedAt: NOW });
    expect(() => store().propose({ ...boost, dailyBudget: 1500, days: 10 })).toThrow(/only LKR 5000 is left/);
  });

  it("uses the caps the console wrote", () => {
    mkdirSync(path.join(content, "ads"));
    writeFileSync(path.join(content, "ads", "limits.json"), JSON.stringify({ currency: "USD", dailyCap: 5, monthlyCap: 60 }));
    expect(() => store().propose(boost)).toThrow(/cap of USD 5 a day/);
    expect(store().propose({ ...boost, dailyBudget: 4, days: 3 }).budget).toMatchObject({ currency: "USD", total: 12 });
    expect(store().list().caps).toMatchObject({ currency: "USD", monthly: 60, committedThisMonth: 0, leftThisMonth: 60 });
  });

  it("validates the audience and required text", () => {
    expect(() => store().propose({ ...boost, countries: ["Sri Lanka"] })).toThrow(/two-letter/);
    expect(() => store().propose({ ...boost, ageMin: 16 })).toThrow(/between 18 and 65/);
    expect(() => store().propose({ ...boost, genders: "everyone" })).toThrow(/genders must be/);
    expect(() => store().propose({ ...boost, rationale: " " })).toThrow(/rationale is required/);
    expect(() => store().propose({ ...boost, kind: "launch" })).toThrow(/kind must be/);
  });

  it("proposes a pause only for a running campaign", () => {
    const running = store().propose(boost);
    expect(() => store().propose({ kind: "pause", name: "Pause", rationale: "Cost too high.", targetId: running.id })).toThrow(/is pending/);
    setStatus(running.id, { status: "active", approvedAt: NOW });
    const pause = store().propose({ kind: "pause", name: "Pause", rationale: "Cost too high.", targetId: running.id });
    expect(saved(pause.id)).toMatchObject({ kind: "pause", targetId: running.id, status: "pending" });
    expect(saved(pause.id).budget).toBeUndefined();
    expect(() => store().propose({ kind: "pause", name: "Pause", rationale: "x", targetId: "ad-20260101-aaaaaaaaaa" })).toThrow(/existing proposal/);
  });
});

describe("listing", () => {
  it("shows status, review notes and what is left this month", () => {
    const first = store(NOW).propose(boost);
    const second = store(NOW + 1000).propose({ ...boost, name: "Second" });
    setStatus(first.id, { status: "rejected", review: { at: 1, decision: "rejected", note: "Too broad" } });
    setStatus(second.id, { status: "active", approvedAt: NOW, meta: { endsAt: "2026-12-11T10:00:00.000Z" } });
    const list = store().list();
    expect(list.caps).toMatchObject({ committedThisMonth: 5000, leftThisMonth: 15000 });
    expect(list.proposals.map((proposal) => proposal.id)).toEqual([second.id, first.id]);
    expect(store().list({ status: "rejected" }).proposals[0]).toMatchObject({ reviewNote: "Too broad" });
    expect(() => store().list({ status: "live" })).toThrow(/status must be/);
  });

  it("counts a month in Sri Lanka time", () => {
    expect(monthKey(Date.UTC(2026, 10, 30, 19, 0))).toBe("2026-12");
    expect(monthKey(Date.UTC(2026, 10, 30, 18, 0))).toBe("2026-11");
    const proposal = { status: "ended", approvedAt: Date.UTC(2026, 10, 2), updatedAt: NOW, budget: { total: 900 } } as Proposal;
    expect(committedThisMonth([proposal], NOW)).toBe(0);
  });
});

describe("insights", () => {
  it("reads campaign results with one GET and works out cost per chat", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              campaign_id: "9",
              campaign_name: "Chats",
              spend: "3000",
              impressions: "12000",
              reach: "9000",
              clicks: "150",
              ctr: "1.25",
              actions: [
                { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "20" },
                { action_type: "link_click", value: "100" },
              ],
            },
          ],
        }),
      };
    };
    const result = await createAdsInsights({ token: "t", adAccountId: "act_123456" }, fetchImpl).campaigns("last_7d");
    expect(result.totalSpend).toBe(3000);
    expect(result.campaigns[0]).toMatchObject({ conversationsStarted: 20, costPerConversation: 150, costPerLinkClick: 30, ctrPercent: 1.25 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^GET https:\/\/graph\.facebook\.com\/v25\.0\/act_123456\/insights\?/);
  });

  it("explains missing settings and rejects odd account ids", async () => {
    expect(() => accountId("act_12/../me")).toThrow(/numeric/);
    await expect(createAdsInsights({ token: "t" }).campaigns()).rejects.toThrow(/META_AD_ACCOUNT_ID/);
    await expect(createAdsInsights({ adAccountId: "123456" }).campaigns()).rejects.toThrow(/ZYQENTRA_META_READ_TOKEN/);
  });
});
