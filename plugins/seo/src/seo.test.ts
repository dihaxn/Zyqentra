import { generateKeyPairSync, createVerify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSearchConsole, pageSpeed, parseServiceAccount, parseSites, signedAssertion, type FetchJson } from "./google.js";
import { analyzePage, auditSite, robotsBlocksAll, sitemapLocations, type FetchLike } from "./site-audit.js";

const GOOD = `<!doctype html><html lang="en"><head><title>POS and ERP software for Sri Lankan shops</title>
<meta name="description" content="ZyoraERP is billing, stock and multi-branch software built for Sri Lankan shops. Start a free trial today.">
<meta name="viewport" content="width=device-width"><link rel="canonical" href="https://zyoraerp.com/">
<meta property="og:image" content="https://zyoraerp.com/og.png"><script type="application/ld+json">{}</script></head>
<body><h1>Billing in three clicks</h1><p>${"word ".repeat(200)}</p><a href="/pricing">Pricing</a><a href="https://other.example/">x</a><img src="a.png" alt="POS screen"></body></html>`;

function site(routes: Record<string, { status?: number; body?: string; location?: string }>, calls: string[] = []): FetchLike {
  return async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${input}`);
    const route = routes[input];
    if (!route) return new Response("not found", { status: 404 });
    return new Response(route.body ?? "", { status: route.status ?? 200, headers: route.location ? { location: route.location } : {} });
  };
}

describe("page analysis", () => {
  it("passes a well-formed page and lists its internal links", () => {
    const result = analyzePage(GOOD, new URL("https://zyoraerp.com/"));
    expect(result.issues).toEqual([]);
    expect(result.internalLinks).toEqual(["https://zyoraerp.com/pricing"]);
    expect(result.structuredData).toBe(true);
  });

  it("reports the problems of a bare page", () => {
    const codes = analyzePage("<html><body><h1>a</h1><h1>b</h1><img src=x></body></html>", new URL("https://zyoraerp.com/x")).issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(["title-missing", "description-missing", "h1-multiple", "viewport-missing", "lang-missing", "img-alt-missing", "thin-content"]));
  });
});

describe("robots and sitemaps", () => {
  it("detects a site-wide block only for all crawlers", () => {
    expect(robotsBlocksAll("User-agent: *\nDisallow: /")).toBe(true);
    expect(robotsBlocksAll("User-agent: *\nDisallow: /admin\n\nUser-agent: BadBot\nDisallow: /")).toBe(false);
  });

  it("reads page lists and sitemap indexes", () => {
    expect(sitemapLocations("<urlset><url><loc>https://a/1</loc></url><url><loc><![CDATA[https://a/2?x=1&amp;y=2]]></loc></url></urlset>").pages).toEqual(["https://a/1", "https://a/2?x=1&y=2"]);
    expect(sitemapLocations("<sitemapindex><sitemap><loc>https://a/s1.xml</loc></sitemap></sitemapindex>").sitemaps).toEqual(["https://a/s1.xml"]);
  });
});

describe("site audit", () => {
  it("crawls the sitemap, flags duplicates and broken pages, GET only", async () => {
    const calls: string[] = [];
    const audit = await auditSite({
      url: "https://zyoraerp.com/",
      fetchImpl: site(
        {
          "https://zyoraerp.com/robots.txt": { body: "User-agent: *\nAllow: /\nSitemap: https://zyoraerp.com/sitemap.xml" },
          "https://zyoraerp.com/sitemap.xml": { body: "<urlset><url><loc>https://zyoraerp.com/</loc></url><url><loc>https://zyoraerp.com/pricing</loc></url><url><loc>https://zyoraerp.com/gone</loc></url><url><loc>https://evil.example/</loc></url></urlset>" },
          "https://zyoraerp.com/": { body: GOOD },
          "https://zyoraerp.com/pricing": { body: GOOD },
        },
        calls,
      ),
    });
    expect(audit.pagesInSitemap).toBe(4);
    expect(audit.pagesChecked).toBe(3);
    const codes = audit.siteIssues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(["duplicate-title", "duplicate-description", "sitemap-broken-pages", "sitemap-offsite"]));
    expect(audit.score).toBeLessThan(100);
    expect(calls.every((call) => call.startsWith("GET https://zyoraerp.com/"))).toBe(true);
  });

  it("reports a missing sitemap and falls back to links on the home page", async () => {
    const audit = await auditSite({
      url: "https://zyoraerp.com/",
      fetchImpl: site({ "https://zyoraerp.com/": { body: GOOD }, "https://zyoraerp.com/pricing": { body: GOOD.replace("Billing in three clicks", "Plans") } }),
    });
    expect(audit.siteIssues.map((issue) => issue.code)).toEqual(expect.arrayContaining(["robots-missing", "sitemap-missing"]));
    expect(audit.pages.map((page) => page.url)).toEqual(["https://zyoraerp.com/", "https://zyoraerp.com/pricing"]);
  });

  it("refuses hosts outside the allowlist, including through a redirect", async () => {
    await expect(auditSite({ url: "https://evil.example/" })).rejects.toThrow(/not an allowed host/);
    await expect(auditSite({ url: "http://zyoraerp.com/" })).rejects.toThrow(/Only https/);
    const audit = await auditSite({
      url: "https://zyoraerp.com/",
      fetchImpl: site({ "https://zyoraerp.com/": { status: 302, location: "https://169.254.169.254/latest" } }),
    });
    expect(audit.pages[0]?.issues[0]).toMatchObject({ code: "unreachable" });
    expect(audit.pages[0]?.issues[0]?.message).toMatch(/not an allowed host/);
  });
});

describe("Search Console", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const key = JSON.stringify({ client_email: "seo@project.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });

  it("signs a read-only assertion with the service account key", () => {
    const jwt = signedAssertion(parseServiceAccount(key), 1_800_000_000);
    const [header, claims, signature] = jwt.split(".") as [string, string, string];
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ iss: "seo@project.iam.gserviceaccount.com", scope: "https://www.googleapis.com/auth/webmasters.readonly" });
    expect(createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  });

  it("accepts base64 credentials and explains bad ones", () => {
    expect(parseServiceAccount(Buffer.from(key).toString("base64")).client_email).toBe("seo@project.iam.gserviceaccount.com");
    expect(() => parseServiceAccount(undefined)).toThrow(/not connected/);
    expect(() => parseServiceAccount("{}")).toThrow(/client_email/);
    expect(parseSites("sc-domain:zyoraerp.com, https://zyqentra.com/ , http://bad, javascript:x")).toEqual(["sc-domain:zyoraerp.com", "https://zyqentra.com/"]);
  });

  it("queries only configured properties and rounds the numbers", async () => {
    const calls: Array<{ url: string; body?: string }> = [];
    const fetchImpl: FetchJson = async (url, init) => {
      calls.push({ url, body: init?.body });
      if (url.includes("oauth2")) return { ok: true, status: 200, json: async () => ({ access_token: "ya29", expires_in: 3600 }) };
      return { ok: true, status: 200, json: async () => ({ rows: [{ keys: ["pos system sri lanka"], clicks: 4, impressions: 120, ctr: 0.0333, position: 8.44 }] }) };
    };
    const client = createSearchConsole({ credentials: key, sites: "sc-domain:zyoraerp.com" }, fetchImpl, () => Date.UTC(2026, 11, 6));
    const result = await client.performance({ country: "LKA" });
    expect(result).toMatchObject({ from: "2026-11-07", to: "2026-12-04", rows: [{ key: "pos system sri lanka", clicks: 4, ctr: 3.3, position: 8.4 }] });
    expect(calls[1]?.url).toBe("https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Azyoraerp.com/searchAnalytics/query");
    expect(JSON.parse(calls[1]?.body ?? "{}").dimensionFilterGroups[0].filters[0].expression).toBe("lka");
    await client.performance({});
    expect(calls.filter((call) => call.url.includes("oauth2")).length).toBe(1);
    await expect(client.performance({ site: "sc-domain:other.com" })).rejects.toThrow(/not a configured/);
    await expect(createSearchConsole({ credentials: key }).performance({})).rejects.toThrow(/ZYQENTRA_GSC_SITES/);
  });
});

describe("PageSpeed", () => {
  it("summarises scores, metrics and the biggest fixes for an allowed page", async () => {
    let asked = "";
    const result = await pageSpeed({
      url: "https://zyoraerp.com/",
      fetchImpl: async (url) => {
        asked = url;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            lighthouseResult: {
              categories: { performance: { score: 0.62 }, seo: { score: 0.9 } },
              audits: {
                "largest-contentful-paint": { displayValue: "4.1 s", score: 0.4 },
                "unused-javascript": { title: "Reduce unused JavaScript", score: 0.3, details: { overallSavingsMs: 900 } },
                "small-win": { title: "Tiny", score: 0.5, details: { overallSavingsMs: 20 } },
              },
            },
          }),
        };
      },
    });
    expect(asked).toContain("strategy=mobile");
    expect(result).toMatchObject({ performanceScore: 62, seoScore: 90, lab: { largestContentfulPaint: "4.1 s" }, opportunities: [{ fix: "Reduce unused JavaScript", savesMs: 900 }] });
    await expect(pageSpeed({ url: "https://evil.example/" })).rejects.toThrow(/not an allowed host/);
  });
});
