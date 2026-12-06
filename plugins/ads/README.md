# zyqentra-ads

Tools for the Ads agent:

| Tool | What it does |
| --- | --- |
| `zyqentra_ads_propose` | Adds a campaign, boost or pause proposal as `pending`. |
| `zyqentra_ads_list` | Lists proposals with status, the owner's note, results and what is left under the caps. |
| `zyqentra_ads_insights` | Read-only results per campaign from the Meta ad account. |

Agents **cannot spend**. A proposal is a JSON file in `<contentDir>/ads/`. The console shows it
on the Ads page, and only when a signed-in human approves does the console create the campaign
with the ads token, which lives in the console's environment, never the Gateway's.

The console enforces the caps again at approval (`ZYQENTRA_ADS_DAILY_CAP`,
`ZYQENTRA_ADS_MONTHLY_CAP`, `ZYQENTRA_ADS_CURRENCY`) and writes them to `ads/limits.json` so
the agent can plan inside them. Every campaign gets an end date and a lifetime budget, so Meta
itself stops spending at the approved total.

Gateway environment (optional, for results only): `ZYQENTRA_META_READ_TOKEN` (needs `ads_read`),
`META_AD_ACCOUNT_ID`, `META_GRAPH_VERSION`.
