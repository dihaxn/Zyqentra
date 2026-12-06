// Ad proposals: one JSON file per proposal in a folder shared with the console. Agents can
// only add `pending` proposals and read them. Approving, creating the campaign, pausing and
// every other status change happen in the console, which holds the ads credentials and
// enforces the budget caps again at approval time.
//
//   <contentDir>/ads/<id>.json      proposal record (format version 1, see Proposal)
//   <contentDir>/ads/limits.json    caps the console enforces, written by the console
//   <contentDir>/posts/<id>.json    the social queue (read-only here)
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const KINDS = ["boost", "messages", "traffic", "pause"] as const;
export type Kind = (typeof KINDS)[number];
export const STATUSES = ["pending", "creating", "active", "paused", "ended", "failed", "rejected"] as const;
export type Status = (typeof STATUSES)[number];
export const DESTINATIONS = ["whatsapp", "messenger", "instagram"] as const;
export const BOOST_PLATFORMS = ["facebook", "instagram"] as const;
export const GENDERS = ["all", "men", "women"] as const;

/** Statuses that count against the monthly cap: money is or may still be committed. */
export const COMMITTED: readonly Status[] = ["creating", "active", "paused", "ended"];

export const DEFAULT_LIMITS = { currency: "LKR", dailyCap: 1500, monthlyCap: 20000 };
export type Limits = typeof DEFAULT_LIMITS;

export const PROPOSAL_ID = /^ad-\d{8}-[0-9a-f]{10}$/;
const POST_ID = /^\d{8}-[0-9a-f]{10}$/;
export const MAX_DAYS = 30;

export type Proposal = {
  v: 1;
  id: string;
  status: Status;
  kind: Kind;
  createdAt: number;
  updatedAt: number;
  name: string;
  rationale: string;
  expected?: string;
  cardId?: string;
  postId?: string;
  platform?: (typeof BOOST_PLATFORMS)[number];
  destination?: (typeof DESTINATIONS)[number];
  link?: string;
  headline?: string;
  primaryText?: string;
  audience?: { countries: string[]; ageMin: number; ageMax: number; genders: (typeof GENDERS)[number] };
  budget?: { currency: string; daily: number; days: number; total: number };
  targetId?: string;
  // Written by the console:
  review?: { at: number; decision: "approved" | "rejected"; note?: string };
  approvedAt?: number;
  meta?: { campaignId?: string; adsetId?: string; creativeId?: string; adId?: string; endsAt?: string };
  results?: { spend?: number; reach?: number; impressions?: number; clicks?: number; at?: number };
  error?: string;
};

export type ProposeInput = {
  kind: string;
  name: string;
  rationale: string;
  expected?: string;
  cardId?: string;
  postId?: string;
  platform?: string;
  destination?: string;
  link?: string;
  headline?: string;
  primaryText?: string;
  countries?: string[];
  ageMin?: number;
  ageMax?: number;
  genders?: string;
  dailyBudget?: number;
  days?: number;
  targetId?: string;
};

function text(value: string | undefined, field: string, max: number, required = false): string | undefined {
  const trimmed = (value ?? "").trim();
  if (trimmed === "") {
    if (required) throw new Error(`${field} is required.`);
    return undefined;
  }
  if (trimmed.length > max) throw new Error(`${field} is longer than ${max} characters.`);
  return trimmed;
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], field: string): T {
  const lower = (value ?? "").trim().toLowerCase();
  if (!(allowed as readonly string[]).includes(lower)) throw new Error(`${field} must be one of ${allowed.join(", ")}.`);
  return lower as T;
}

/** The calendar month a timestamp falls in, in Sri Lanka time (UTC+5:30, no daylight saving). */
export function monthKey(ms: number): string {
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 7);
}

/** Budget already committed this month by approved proposals. */
export function committedThisMonth(proposals: Proposal[], now: number): number {
  const month = monthKey(now);
  return proposals
    .filter((proposal) => proposal.budget && COMMITTED.includes(proposal.status) && monthKey(proposal.approvedAt ?? proposal.updatedAt) === month)
    .reduce((sum, proposal) => sum + (proposal.budget?.total ?? 0), 0);
}

function writeAtomic(file: string, data: string) {
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

type QueuePost = {
  id: string;
  status: string;
  platforms: string[];
  caption?: string;
  media?: { kind: string } | null;
  results?: Record<string, { status?: string; id?: string }>;
};

export function createProposals(options: { contentDir: string; now?: () => number }) {
  const now = options.now ?? Date.now;
  const adsDir = path.join(options.contentDir, "ads");

  function limits(): Limits {
    try {
      const saved = JSON.parse(readFileSync(path.join(adsDir, "limits.json"), "utf8")) as Partial<Limits>;
      if (typeof saved.currency === "string" && Number(saved.dailyCap) > 0 && Number(saved.monthlyCap) > 0) {
        return { currency: saved.currency, dailyCap: Number(saved.dailyCap), monthlyCap: Number(saved.monthlyCap) };
      }
    } catch {
      // The console has not written its caps yet: fall back to the defaults.
    }
    return DEFAULT_LIMITS;
  }

  function all(): Proposal[] {
    let files: string[] = [];
    try {
      files = readdirSync(adsDir).filter((file) => PROPOSAL_ID.test(file.replace(/\.json$/, "")) && file.endsWith(".json"));
    } catch {
      return [];
    }
    const proposals: Proposal[] = [];
    for (const file of files) {
      try {
        const proposal = JSON.parse(readFileSync(path.join(adsDir, file), "utf8")) as Proposal;
        if (proposal?.v === 1 && typeof proposal.id === "string") proposals.push(proposal);
      } catch {
        // A half-written or foreign file: skip it.
      }
    }
    return proposals.sort((a, b) => b.createdAt - a.createdAt);
  }

  function post(id: string | undefined): QueuePost {
    if (!id || !POST_ID.test(id)) throw new Error("postId must be the id of a queued post (see zyqentra_social_list_posts).");
    try {
      return JSON.parse(readFileSync(path.join(options.contentDir, "posts", `${id}.json`), "utf8")) as QueuePost;
    } catch {
      throw new Error(`No queued post ${id}.`);
    }
  }

  return {
    limits,

    propose(input: ProposeInput) {
      const kind = oneOf(input.kind, KINDS, "kind");
      const created = now();
      const base = {
        v: 1 as const,
        id: `ad-${new Date(created).toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(5).toString("hex")}`,
        status: "pending" as const,
        kind,
        createdAt: created,
        updatedAt: created,
        name: text(input.name, "name", 100, true) as string,
        rationale: text(input.rationale, "rationale", 1000, true) as string,
        ...(text(input.expected, "expected", 300) ? { expected: text(input.expected, "expected", 300) } : {}),
        ...(text(input.cardId, "cardId", 100) ? { cardId: text(input.cardId, "cardId", 100) } : {}),
      };
      const existing = all();
      let proposal: Proposal;

      if (kind === "pause") {
        const target = existing.find((item) => item.id === input.targetId);
        if (!target) throw new Error("targetId must be the id of an existing proposal (see zyqentra_ads_list).");
        if (target.status !== "active") throw new Error(`Proposal ${target.id} is ${target.status}; only an active campaign can be paused.`);
        proposal = { ...base, targetId: target.id };
      } else {
        const cap = limits();
        const daily = Number(input.dailyBudget);
        const days = Math.trunc(Number(input.days));
        if (!Number.isFinite(daily) || daily <= 0) throw new Error(`dailyBudget must be a positive amount in ${cap.currency}.`);
        if (!Number.isFinite(days) || days < 1 || days > MAX_DAYS) throw new Error(`days must be between 1 and ${MAX_DAYS}.`);
        if (daily > cap.dailyCap) throw new Error(`dailyBudget ${daily} is over the owner's cap of ${cap.currency} ${cap.dailyCap} a day per campaign.`);
        const total = Math.round(daily * days * 100) / 100;
        const committed = committedThisMonth(existing, created);
        if (committed + total > cap.monthlyCap) {
          throw new Error(
            `This would commit ${cap.currency} ${total}, but only ${cap.currency} ${Math.max(0, cap.monthlyCap - committed)} is left under this month's cap of ${cap.monthlyCap}. Propose less, or ask the owner to raise the cap.`,
          );
        }
        const countries = [...new Set((input.countries?.length ? input.countries : ["LK"]).map((country) => country.trim().toUpperCase()))];
        if (countries.length > 5 || countries.some((country) => !/^[A-Z]{2}$/.test(country))) {
          throw new Error('countries must be up to 5 two-letter codes, e.g. ["LK"].');
        }
        const ageMin = Math.trunc(input.ageMin ?? 21);
        const ageMax = Math.trunc(input.ageMax ?? 55);
        if (ageMin < 18 || ageMax > 65 || ageMin > ageMax) throw new Error("ageMin and ageMax must be between 18 and 65, with ageMin not above ageMax.");
        const genders = oneOf(input.genders ?? "all", GENDERS, "genders");
        const queued = post(input.postId);
        const targeting = { audience: { countries, ageMin, ageMax, genders }, budget: { currency: cap.currency, daily, days, total }, postId: queued.id };

        if (kind === "boost") {
          const platform = oneOf(input.platform ?? "facebook", BOOST_PLATFORMS, "platform");
          if (queued.results?.[platform]?.status !== "published") {
            throw new Error(`Post ${queued.id} is not published on ${platform} yet; only a published post can be boosted.`);
          }
          proposal = { ...base, ...targeting, platform };
        } else {
          if (queued.status === "rejected") throw new Error(`Post ${queued.id} was rejected by the owner; use another post.`);
          if (queued.media?.kind !== "image") throw new Error("Message and traffic ads need a post with an image (video ad creatives are not supported yet).");
          const copy = {
            ...(text(input.headline, "headline", 60) ? { headline: text(input.headline, "headline", 60) } : {}),
            ...(text(input.primaryText, "primaryText", 600) ? { primaryText: text(input.primaryText, "primaryText", 600) } : {}),
          };
          if (kind === "messages") {
            proposal = { ...base, ...targeting, ...copy, destination: oneOf(input.destination, DESTINATIONS, "destination") };
          } else {
            let link: URL;
            try {
              link = new URL(input.link ?? "");
            } catch {
              throw new Error("link must be the full https URL the ad opens.");
            }
            if (link.protocol !== "https:" || link.username || link.password) throw new Error("link must be a plain https URL.");
            proposal = { ...base, ...targeting, ...copy, link: link.toString() };
          }
        }
      }

      mkdirSync(adsDir, { recursive: true });
      writeAtomic(path.join(adsDir, `${proposal.id}.json`), `${JSON.stringify(proposal, null, 2)}\n`);
      return {
        id: proposal.id,
        status: proposal.status,
        kind: proposal.kind,
        budget: proposal.budget ?? null,
        next: "Waiting for the owner on the console's Ads page. Nothing is running and nothing is spent until they approve it.",
      };
    },

    list(params: { status?: string; limit?: number } = {}) {
      if (params.status && !(STATUSES as readonly string[]).includes(params.status)) {
        throw new Error(`status must be one of ${STATUSES.join(", ")}.`);
      }
      const limit = Math.min(50, Math.max(1, Math.trunc(params.limit ?? 20)));
      const proposals = all();
      const cap = limits();
      const committed = committedThisMonth(proposals, now());
      return {
        caps: { currency: cap.currency, dailyPerCampaign: cap.dailyCap, monthly: cap.monthlyCap, committedThisMonth: committed, leftThisMonth: Math.max(0, cap.monthlyCap - committed) },
        proposals: proposals
          .filter((proposal) => !params.status || proposal.status === params.status)
          .slice(0, limit)
          .map((proposal) => ({
            id: proposal.id,
            status: proposal.status,
            kind: proposal.kind,
            name: proposal.name,
            postId: proposal.postId ?? null,
            targetId: proposal.targetId ?? null,
            destination: proposal.destination ?? proposal.platform ?? proposal.link ?? null,
            budget: proposal.budget ?? null,
            createdAt: new Date(proposal.createdAt).toISOString(),
            endsAt: proposal.meta?.endsAt ?? null,
            reviewNote: proposal.review?.note ?? null,
            results: proposal.results ?? null,
            error: proposal.error ?? null,
          })),
      };
    },
  };
}
