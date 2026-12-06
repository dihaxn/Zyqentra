// Read-only Google data for the SEO agent: Search Console search analytics (service account)
// and PageSpeed Insights. Only fixed Google hosts are contacted.
import { createSign } from "node:crypto";
import { DEFAULT_ALLOWED_HOSTS, isAllowedHost, parseAllowedUrl } from "./hosts.js";

export type FetchJson = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEARCH_CONSOLE = "https://searchconsole.googleapis.com/webmasters/v3";
const PAGESPEED = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

export type ServiceAccount = { client_email: string; private_key: string };

/** The service account key from the environment: raw JSON or base64 of it. */
export function parseServiceAccount(raw: string | undefined): ServiceAccount {
  if (!raw || raw.trim() === "") {
    throw new Error("Search Console is not connected: set ZYQENTRA_GSC_CREDENTIALS on the Gateway to a Google service account key (JSON).");
  }
  let text = raw.trim();
  if (!text.startsWith("{")) text = Buffer.from(text, "base64").toString("utf8");
  let key: Partial<ServiceAccount>;
  try {
    key = JSON.parse(text) as Partial<ServiceAccount>;
  } catch {
    throw new Error("ZYQENTRA_GSC_CREDENTIALS is not valid JSON (or base64 of JSON).");
  }
  if (typeof key.client_email !== "string" || typeof key.private_key !== "string") {
    throw new Error("ZYQENTRA_GSC_CREDENTIALS needs client_email and private_key (a service account key).");
  }
  return { client_email: key.client_email, private_key: key.private_key };
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

export function signedAssertion(account: ServiceAccount, nowSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }));
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(account.private_key);
  return `${header}.${claims}.${base64url(signature)}`;
}

/** Search Console property ids look like "sc-domain:example.com" or "https://example.com/". */
export function parseSites(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((site) => site.trim())
    .filter((site) => /^sc-domain:[a-z0-9.-]+$/i.test(site) || /^https:\/\/[a-z0-9.-]+\/$/i.test(site));
}

const DAY = 86_400_000;
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type SearchRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };

export function createSearchConsole(
  env: { credentials?: string; sites?: string },
  fetchImpl: FetchJson = fetch as unknown as FetchJson,
  now: () => number = Date.now,
) {
  let cached: { token: string; expires: number } | null = null;

  async function token(): Promise<string> {
    if (cached && cached.expires > now() + 60_000) return cached.token;
    const account = parseServiceAccount(env.credentials);
    const response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: signedAssertion(account, Math.floor(now() / 1000)),
      }).toString(),
    });
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
    if (!response.ok || !body.access_token) throw new Error(`Google sign-in failed: ${body.error_description ?? `HTTP ${response.status}`}`);
    cached = { token: body.access_token, expires: now() + (body.expires_in ?? 3600) * 1000 };
    return cached.token;
  }

  return {
    sites: () => parseSites(env.sites),

    async performance(params: { site?: string; days?: number; dimension?: "query" | "page"; limit?: number; country?: string }) {
      const sites = parseSites(env.sites);
      if (sites.length === 0) throw new Error('Set ZYQENTRA_GSC_SITES on the Gateway, for example "sc-domain:zyoraerp.com".');
      const site = params.site ?? (sites[0] as string);
      if (!sites.includes(site)) throw new Error(`${site} is not a configured Search Console property (${sites.join(", ")}).`);
      const days = Math.min(480, Math.max(1, Math.trunc(params.days ?? 28)));
      const dimension = params.dimension ?? "query";
      const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)));
      const country = params.country?.trim().toLowerCase();
      if (country && !/^[a-z]{3}$/.test(country)) throw new Error('country must be a 3-letter code such as "lka".');
      // Search Console data lags about two days.
      const end = now() - 2 * DAY;
      const body = {
        startDate: isoDate(end - (days - 1) * DAY),
        endDate: isoDate(end),
        dimensions: [dimension],
        rowLimit: limit,
        ...(country ? { dimensionFilterGroups: [{ filters: [{ dimension: "country", operator: "equals", expression: country }] }] } : {}),
      };
      const response = await fetchImpl(`${SEARCH_CONSOLE}/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as {
        rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }>;
        error?: { message?: string };
      };
      if (!response.ok) {
        throw new Error(
          `Search Console: ${data.error?.message ?? `HTTP ${response.status}`}. Check that the service account is added as a user on ${site}.`,
        );
      }
      const rows: SearchRow[] = (data.rows ?? []).map((row) => ({
        key: row.keys?.[0] ?? "",
        clicks: row.clicks ?? 0,
        impressions: row.impressions ?? 0,
        ctr: Math.round((row.ctr ?? 0) * 1000) / 10,
        position: Math.round((row.position ?? 0) * 10) / 10,
      }));
      return {
        site,
        from: body.startDate,
        to: body.endDate,
        dimension,
        totals: { clicks: rows.reduce((sum, row) => sum + row.clicks, 0), impressions: rows.reduce((sum, row) => sum + row.impressions, 0) },
        rows,
        note: rows.length === 0 ? "No search data yet for this period. New sites take weeks to appear." : "ctr is a percentage; position is the average rank (1 is the top).",
      };
    },
  };
}

type Audit = { title?: string; score?: number | null; displayValue?: string; numericValue?: number; details?: { overallSavingsMs?: number } };

export async function pageSpeed(options: {
  url: string;
  strategy?: "mobile" | "desktop";
  allowedHosts?: readonly string[];
  apiKey?: string;
  fetchImpl?: FetchJson;
}) {
  const allowedHosts = options.allowedHosts ?? DEFAULT_ALLOWED_HOSTS;
  const url = parseAllowedUrl(options.url, allowedHosts);
  if (!isAllowedHost(url.hostname, allowedHosts)) throw new Error(`${url.hostname} is not an allowed host.`);
  const strategy = options.strategy === "desktop" ? "desktop" : "mobile";
  const query = new URLSearchParams({ url: url.toString(), strategy });
  query.append("category", "performance");
  query.append("category", "seo");
  if (options.apiKey) query.set("key", options.apiKey);
  const fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchJson);
  const response = await fetchImpl(`${PAGESPEED}?${query.toString()}`);
  const body = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    lighthouseResult?: { categories?: Record<string, { score?: number | null }>; audits?: Record<string, Audit> };
    loadingExperience?: { overall_category?: string; metrics?: Record<string, { percentile?: number; category?: string }> };
  };
  if (!response.ok || !body.lighthouseResult) {
    throw new Error(`PageSpeed Insights: ${body.error?.message ?? `HTTP ${response.status}`}`);
  }
  const audits = body.lighthouseResult.audits ?? {};
  const score = (name: string) => {
    const value = body.lighthouseResult?.categories?.[name]?.score;
    return typeof value === "number" ? Math.round(value * 100) : null;
  };
  const metric = (id: string) => audits[id]?.displayValue ?? null;
  const opportunities = Object.values(audits)
    .filter((audit) => typeof audit.score === "number" && audit.score < 0.9 && (audit.details?.overallSavingsMs ?? 0) > 100)
    .sort((a, b) => (b.details?.overallSavingsMs ?? 0) - (a.details?.overallSavingsMs ?? 0))
    .slice(0, 6)
    .map((audit) => ({ fix: audit.title ?? "", savesMs: Math.round(audit.details?.overallSavingsMs ?? 0) }));
  const field = body.loadingExperience?.metrics;
  return {
    url: url.toString(),
    strategy,
    performanceScore: score("performance"),
    seoScore: score("seo"),
    lab: {
      largestContentfulPaint: metric("largest-contentful-paint"),
      totalBlockingTime: metric("total-blocking-time"),
      cumulativeLayoutShift: metric("cumulative-layout-shift"),
      speedIndex: metric("speed-index"),
    },
    realUsers: field
      ? {
          overall: body.loadingExperience?.overall_category ?? null,
          lcpMs: field.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? null,
          inpMs: field.INTERACTION_TO_NEXT_PAINT?.percentile ?? null,
          cls: field.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile !== undefined ? field.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100 : null,
        }
      : null,
    opportunities,
  };
}
