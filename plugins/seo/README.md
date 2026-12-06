# zyqentra-seo

Read-only search tools for the SEO agent:

| Tool | What it does |
| --- | --- |
| `zyqentra_seo_site_audit` | Crawls one of the company's sites: robots.txt, the sitemap and each page's title, description, headings, canonical, alt text and structured data. Score plus issues. |
| `zyqentra_seo_search_performance` | Google Search Console: top searches or pages with clicks, impressions, click rate and position. |
| `zyqentra_seo_page_speed` | Google PageSpeed Insights for one page: scores, loading metrics and the biggest fixes. |

Only hosts in `allowedHosts` can be crawled or measured (redirects are checked too), so the
tools cannot be pointed at internal services or other people's sites.

Gateway environment (all optional):

- `ZYQENTRA_SEO_HOSTS`: comma-separated hosts, e.g. `zyoraerp.com,*.zyoraerp.com,zyqentra.com`.
- `ZYQENTRA_GSC_CREDENTIALS`: a Google service account key (the JSON, or base64 of it). Add the
  account's email as a user on each Search Console property. Scope used: `webmasters.readonly`.
- `ZYQENTRA_GSC_SITES`: comma-separated properties, e.g. `sc-domain:zyoraerp.com`.
- `ZYQENTRA_PAGESPEED_KEY`: optional API key; PageSpeed works without one at low volume.
