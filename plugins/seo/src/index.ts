import { Type } from "typebox";
import { defineToolPlugin } from "openclaw/plugin-sdk/tool-plugin";
import { createSearchConsole, pageSpeed } from "./google.js";
import { DEFAULT_ALLOWED_HOSTS } from "./hosts.js";
import { DEFAULT_PAGES, MAX_PAGES, auditSite } from "./site-audit.js";

type SeoConfig = { allowedHosts?: string[] };

const hosts = (config: SeoConfig | undefined) => (config?.allowedHosts?.length ? config.allowedHosts : DEFAULT_ALLOWED_HOSTS);

let searchConsole: ReturnType<typeof createSearchConsole> | undefined;
function searchConsoleClient() {
  searchConsole ??= createSearchConsole({ credentials: process.env.ZYQENTRA_GSC_CREDENTIALS, sites: process.env.ZYQENTRA_GSC_SITES });
  return searchConsole;
}

export default defineToolPlugin({
  id: "zyqentra-seo",
  name: "Zyqentra SEO",
  description: "Search visibility for the company's own sites: crawl and audit a site, read Google Search Console and PageSpeed. Read-only.",
  configSchema: Type.Object({
    allowedHosts: Type.Optional(
      Type.Array(Type.String(), {
        description: `Sites the tools may crawl and measure; "*.example.com" matches subdomains. Default ${DEFAULT_ALLOWED_HOSTS.join(", ")}.`,
      }),
    ),
  }),
  tools: (tool) => [
    tool({
      name: "zyqentra_seo_site_audit",
      label: "Audit a site for search",
      description:
        "Crawl one of the company's sites as a search engine first sees it: robots.txt, the sitemap and each listed page's " +
        "title, description, headings, canonical, alt text, word count and structured data. Returns a 0-100 score, " +
        "site-wide issues (missing sitemap, duplicate titles, broken pages) and issues per page. Read-only.",
      workspaceAccess: false,
      parameters: Type.Object({
        url: Type.String({ description: "The site's home page, e.g. https://zyoraerp.com/." }),
        maxPages: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_PAGES, description: `Pages to check. Default ${DEFAULT_PAGES}.` })),
      }),
      execute: ({ url, maxPages }, config) => auditSite({ url, maxPages, allowedHosts: hosts(config) }),
    }),
    tool({
      name: "zyqentra_seo_search_performance",
      label: "Search Console performance",
      description:
        "Google Search Console for the company's sites: top searches or pages with clicks, impressions, click rate and " +
        "average position over the last days. Read-only. Fails with setup steps if Search Console is not connected.",
      workspaceAccess: false,
      parameters: Type.Object({
        site: Type.Optional(Type.String({ description: 'Search Console property, e.g. "sc-domain:zyoraerp.com". Default: the first configured.' })),
        dimension: Type.Optional(Type.Union([Type.Literal("query"), Type.Literal("page")], { description: "Group by search query (default) or by page." })),
        days: Type.Optional(Type.Integer({ minimum: 1, maximum: 480, description: "Default 28." })),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "Rows. Default 25." })),
        country: Type.Optional(Type.String({ description: 'Only searches from one country, 3-letter code, e.g. "lka" for Sri Lanka.' })),
      }),
      execute: (params) => searchConsoleClient().performance(params),
    }),
    tool({
      name: "zyqentra_seo_page_speed",
      label: "Page speed",
      description:
        "Google PageSpeed Insights for one page of the company's sites: performance and SEO scores, loading metrics, " +
        "real-user data when Google has it, and the fixes that save the most time. Takes up to a minute.",
      workspaceAccess: false,
      parameters: Type.Object({
        url: Type.String({ description: "Full https URL of the page." }),
        strategy: Type.Optional(Type.Union([Type.Literal("mobile"), Type.Literal("desktop")], { description: "Default mobile." })),
      }),
      execute: ({ url, strategy }, config) =>
        pageSpeed({ url, strategy, allowedHosts: hosts(config), apiKey: process.env.ZYQENTRA_PAGESPEED_KEY || undefined }),
    }),
  ],
});
