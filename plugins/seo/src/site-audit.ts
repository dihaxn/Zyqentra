// Crawl a site the way a search engine first sees it: robots.txt, the sitemap, then each
// listed page's served HTML. Only GET requests, only to allowlisted hosts (redirects included).
import { parse } from "node-html-parser";
import { DEFAULT_ALLOWED_HOSTS, parseAllowedUrl } from "./hosts.js";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type Severity = "error" | "warning" | "info";
export type Issue = { severity: Severity; code: string; message: string };

export type PageReport = {
  url: string;
  status: number;
  title: string | null;
  description: string | null;
  h1: string[];
  canonical: string | null;
  wordCount: number;
  structuredData: boolean;
  issues: Issue[];
};

export type SiteAudit = {
  site: string;
  score: number;
  pagesChecked: number;
  pagesInSitemap: number;
  siteIssues: Issue[];
  pages: PageReport[];
};

const MAX_REDIRECTS = 5;
const MAX_BODY = 3_000_000;
export const DEFAULT_PAGES = 20;
export const MAX_PAGES = 60;

const clean = (text: string | undefined | null) => {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  return value === "" ? null : value;
};

/** Pure analysis of one page's served HTML. */
export function analyzePage(html: string, pageUrl: URL): Omit<PageReport, "url" | "status"> & { internalLinks: string[] } {
  const root = parse(html, { comment: false });
  const meta = (selector: string) => clean(root.querySelector(selector)?.getAttribute("content"));
  const structuredData = root.querySelectorAll('script[type="application/ld+json"]').length > 0;
  const hasViewport = Boolean(root.querySelector('meta[name="viewport"]'));
  const ogImage = meta('meta[property="og:image"]');
  root.querySelectorAll("script, style, noscript, template").forEach((node) => node.remove());

  const internal = new Set<string>();
  for (const anchor of root.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href") ?? "";
    if (/^(#|mailto:|tel:|javascript:)/i.test(href)) continue;
    try {
      const target = new URL(href, pageUrl);
      if (target.hostname === pageUrl.hostname && (target.protocol === "https:" || target.protocol === "http:")) {
        target.hash = "";
        internal.add(target.toString());
      }
    } catch {
      // Ignore malformed hrefs.
    }
  }

  const images = root.querySelectorAll("img");
  const withoutAlt = images.filter((image) => image.getAttribute("alt") === undefined).length;
  const text = clean(root.querySelector("body")?.textContent ?? root.textContent) ?? "";
  const title = clean(root.querySelector("title")?.textContent);
  const description = meta('meta[name="description"]');
  const h1 = root.querySelectorAll("h1").map((node) => clean(node.textContent) ?? "");
  const canonical = clean(root.querySelector('link[rel="canonical"]')?.getAttribute("href"));
  const robots = meta('meta[name="robots"]');
  const lang = clean(root.querySelector("html")?.getAttribute("lang"));
  const wordCount = text === "" ? 0 : text.split(" ").length;

  const issues: Issue[] = [];
  const add = (severity: Severity, code: string, message: string) => issues.push({ severity, code, message });
  if (!title) add("error", "title-missing", "No <title>.");
  else if (title.length < 30 || title.length > 65) add("warning", "title-length", `Title is ${title.length} characters; aim for 30 to 65.`);
  if (!description) add("error", "description-missing", "No meta description.");
  else if (description.length < 70 || description.length > 160)
    add("warning", "description-length", `Description is ${description.length} characters; aim for 70 to 160.`);
  if (h1.length === 0) add("warning", "h1-missing", "No <h1> heading.");
  if (h1.length > 1) add("warning", "h1-multiple", `${h1.length} <h1> headings; use one.`);
  if (!hasViewport) add("error", "viewport-missing", "No viewport meta tag; the page is not mobile-friendly.");
  if (!lang) add("warning", "lang-missing", "<html> has no lang attribute.");
  if (robots && /noindex/i.test(robots)) add("warning", "noindex", "The page tells search engines not to index it.");
  if (!canonical) add("info", "canonical-missing", "No canonical link.");
  else {
    try {
      const target = new URL(canonical, pageUrl);
      if (target.hostname !== pageUrl.hostname) add("warning", "canonical-offsite", `Canonical points to another site (${target.hostname}).`);
    } catch {
      add("warning", "canonical-invalid", "The canonical link is not a valid URL.");
    }
  }
  if (!ogImage) add("info", "og-image-missing", "No og:image; shared links have no picture.");
  if (withoutAlt > 0) add("warning", "img-alt-missing", `${withoutAlt} of ${images.length} images have no alt text.`);
  if (wordCount < 150) add("info", "thin-content", `Only ${wordCount} words in the served HTML.`);
  if (!structuredData) add("info", "structured-data-missing", "No JSON-LD structured data.");

  return { title, description, h1, canonical, wordCount, structuredData, issues, internalLinks: [...internal] };
}

/** `<loc>` values of a sitemap or sitemap index. */
export function sitemapLocations(xml: string): { sitemaps: string[]; pages: string[] } {
  const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((match) => (match[1] ?? "").replaceAll("&amp;", "&"));
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  return isIndex ? { sitemaps: locs, pages: [] } : { sitemaps: [], pages: locs };
}

/** Does robots.txt block every crawler from the whole site? */
export function robotsBlocksAll(text: string): boolean {
  let applies = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [key, ...rest] = line.split(":");
    const value = rest.join(":").trim();
    if (/^user-agent$/i.test(key ?? "")) applies = value === "*";
    else if (applies && /^disallow$/i.test(key ?? "") && value === "/") return true;
  }
  return false;
}

export function scoreSite(siteIssues: Issue[], pages: PageReport[]): number {
  const weight = (issue: Issue) => (issue.severity === "error" ? 15 : issue.severity === "warning" ? 5 : 0);
  const sitePenalty = siteIssues.reduce((sum, issue) => sum + weight(issue), 0);
  const pagePenalty = pages.length === 0 ? 0 : pages.reduce((sum, page) => sum + Math.min(40, page.issues.reduce((s, issue) => s + weight(issue), 0)), 0) / pages.length;
  return Math.max(0, Math.round(100 - sitePenalty - pagePenalty));
}

export async function auditSite(options: {
  url: string;
  maxPages?: number;
  allowedHosts?: readonly string[];
  fetchImpl?: FetchLike;
}): Promise<SiteAudit> {
  const allowedHosts = options.allowedHosts ?? DEFAULT_ALLOWED_HOSTS;
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const start = parseAllowedUrl(options.url, allowedHosts);
  const origin = start.origin;
  const limit = Math.min(MAX_PAGES, Math.max(1, Math.trunc(options.maxPages ?? DEFAULT_PAGES)));

  async function get(target: URL, accept: string): Promise<{ url: URL; status: number; body: string }> {
    let url = target;
    for (let hop = 0; ; hop += 1) {
      const response = await fetchImpl(url.toString(), {
        redirect: "manual",
        headers: { "User-Agent": "ZyqentraSEO/1.0", Accept: accept },
        signal: AbortSignal.timeout(30_000),
      });
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        if (hop >= MAX_REDIRECTS) throw new Error(`More than ${MAX_REDIRECTS} redirects from ${target}.`);
        url = parseAllowedUrl(new URL(location, url).toString(), allowedHosts);
        continue;
      }
      return { url, status: response.status, body: (await response.text()).slice(0, MAX_BODY) };
    }
  }

  const siteIssues: Issue[] = [];
  const add = (severity: Severity, code: string, message: string) => siteIssues.push({ severity, code, message });

  let sitemapUrls = [`${origin}/sitemap.xml`];
  try {
    const robots = await get(new URL("/robots.txt", origin), "text/plain");
    if (robots.status >= 400) add("warning", "robots-missing", "No robots.txt.");
    else {
      if (robotsBlocksAll(robots.body)) add("error", "robots-blocks-all", "robots.txt blocks all crawlers from the whole site (Disallow: /).");
      const declared = [...robots.body.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((match) => match[1] ?? "");
      if (declared.length > 0) sitemapUrls = declared;
      else add("info", "robots-no-sitemap", "robots.txt does not name a sitemap.");
    }
  } catch (error) {
    add("warning", "robots-unreachable", `robots.txt could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }

  const listed = new Set<string>();
  const queue = sitemapUrls.slice(0, 5);
  for (let read = 0; queue.length > 0 && read < 10 && listed.size < 2000; read += 1) {
    const next = queue.shift() as string;
    try {
      const sitemap = await get(parseAllowedUrl(next, allowedHosts), "application/xml,text/xml");
      if (sitemap.status >= 400) continue;
      const found = sitemapLocations(sitemap.body);
      queue.push(...found.sitemaps);
      for (const page of found.pages) listed.add(page);
    } catch {
      // An unreadable or off-site sitemap is reported below as "no sitemap".
    }
  }
  if (listed.size === 0) add("error", "sitemap-missing", "No readable sitemap.xml; search engines have to discover pages by links alone.");

  // Pages to check: the start page first, then the sitemap, then links found on the start page.
  const targets: string[] = [start.toString(), ...listed];
  const seen = new Set<string>();
  const pages: PageReport[] = [];
  const linkStatus = new Map<string, number>();
  for (let index = 0; index < targets.length && pages.length < limit; index += 1) {
    const raw = targets[index] as string;
    let target: URL;
    try {
      target = parseAllowedUrl(raw, allowedHosts);
    } catch {
      if (listed.has(raw)) add("warning", "sitemap-offsite", `The sitemap lists a page outside the allowed hosts: ${raw}`);
      continue;
    }
    target.hash = "";
    if (seen.has(target.toString())) continue;
    seen.add(target.toString());
    try {
      const page = await get(target, "text/html");
      linkStatus.set(target.toString(), page.status);
      const { internalLinks, ...facts } = analyzePage(page.body, page.url);
      const issues = [...facts.issues];
      if (page.status >= 400) issues.unshift({ severity: "error", code: "http-status", message: `Returned HTTP ${page.status}.` });
      if (page.url.toString() !== target.toString()) issues.push({ severity: "info", code: "redirected", message: `Redirects to ${page.url}.` });
      pages.push({ url: target.toString(), status: page.status, ...facts, issues });
      if (index === 0 && listed.size === 0) targets.push(...internalLinks);
    } catch (error) {
      pages.push({
        url: target.toString(),
        status: 0,
        title: null,
        description: null,
        h1: [],
        canonical: null,
        wordCount: 0,
        structuredData: false,
        issues: [{ severity: "error", code: "unreachable", message: error instanceof Error ? error.message : String(error) }],
      });
    }
  }

  const duplicates = (pick: (page: PageReport) => string | null, code: string, label: string) => {
    const groups = new Map<string, string[]>();
    for (const page of pages) {
      const value = pick(page);
      if (value) groups.set(value, [...(groups.get(value) ?? []), page.url]);
    }
    for (const [value, urls] of groups) {
      if (urls.length > 1) add("warning", code, `${urls.length} pages share the same ${label} "${value.slice(0, 70)}": ${urls.slice(0, 4).join(", ")}`);
    }
  };
  duplicates((page) => page.title, "duplicate-title", "title");
  duplicates((page) => page.description, "duplicate-description", "description");
  const broken = pages.filter((page) => page.status >= 400 && listed.has(page.url));
  if (broken.length > 0) add("error", "sitemap-broken-pages", `${broken.length} sitemap pages return an error: ${broken.slice(0, 5).map((page) => page.url).join(", ")}`);

  return { site: origin, score: scoreSite(siteIssues, pages), pagesChecked: pages.length, pagesInSitemap: listed.size, siteIssues, pages };
}
