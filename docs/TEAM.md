# The AI team

Five OpenClaw agents share one Workboard and one content queue. You talk to them in the console
(**Chat**), see what each is doing (**Team**), track work (**Board**) and approve posts (**Content**).

| Agent | Role | Tools on top of the minimal profile |
| --- | --- | --- |
| 🧭 `lead` | Project manager, your main contact. Plans, assigns, follows up, daily report. | Workboard, memory, delegate to the others (`sessions_spawn`), read the content queue |
| 📈 `strategist` | Marketing decisions: research, content calendar, ad plans and budgets, reads results. | Web search/fetch, social insights (read-only), content queue (read) |
| 🎬 `marketer` | Captions, ad copy, images and short videos; queues posts for approval. | `image_generate`, `video_generate`, `view_image`, content queue |
| 🛠️ `dev` | ZyoraERP issue triage, implementation plans, PR reviews. | `zyqentra-github` (no merge/push), web fetch |
| 🧪 `qa` | Checks, preview smoke tests, landing-page audits. | `zyqentra-qa`, `zyqentra-github` |

No agent has a shell, file writes, plugin or config changes, a browser, desktop control or
messaging channels. Configured in `scripts/gateway-config.mjs` (`TEAM`); tests check the limits.

## Where their instructions come from

`npm run gateway:setup` (run on every `npm run gateway:dev` and every container start) writes each
agent's workspace `AGENTS.md` from three files, so edit these and restart:

- `team/agents/<id>.md`: the role
- `team/TEAM.md`: how the team works and the hard rules (nothing public without you, no money, no
  merges, no invented facts)
- `team/COMPANY.md`: the company profile. **Fill in the `<fill in>` parts** (website, contact,
  prices) so the marketers never guess.

## Routines

`scripts/team-schedules.mjs` registers these with OpenClaw (Asia/Colombo time). Each run shows up in
that agent's chat. Pause or edit them in OpenClaw's Control UI (Automations) at
http://127.0.0.1:18789, or set `ZYQENTRA_SCHEDULES=off` before starting to skip registering them.

| When | Agent | What |
| --- | --- | --- |
| Daily 17:47 | lead | Team report: done, in progress, blocked, posts waiting for you |
| Monday 08:41 | strategist | Review last week's results, plan next week as cards for the marketer |
| Mon/Wed/Fri 10:13 | marketer | Produce and queue the posts assigned to it, fix rejected ones |
| Weekdays 09:07 | dev | Triage Zyora-erp issues and PRs |

Every run costs model tokens; the Team page shows each agent's running total.

## Content: from idea to published post

1. The strategist plans (cards assigned to `marketer`), or you ask the Lead / Marketer in Chat.
2. The marketer generates the image or video and calls `zyqentra_social_queue_post`. The post is
   saved as `pending` in the content folder (`.zyqentra-data/content`, or the `content` volume in Docker).
3. On the **Content** page you see the media and the caption for each platform. Edit the captions,
   pick platforms, then **Approve & publish**. Or **Reject** with a note: the marketer reads it
   (`zyqentra_social_list_posts`) and makes a new version.
4. The console publishes with the tokens in its own environment and records the links, or the error
   per platform. Failed platforms can be retried from **Needs attention**.

Agents cannot publish: the plugin only writes `pending` posts, and the publishing tokens are only
in the console's environment (`deploy/publishing.env` or `apps/console/.env.local`).

## Setting up publishing

See `deploy/publishing.env.example` for every variable.

- **Facebook Page and Instagram**: create a Meta app (Business type), add the Facebook Login for
  Business and Instagram products, connect your Page and its linked Instagram professional account.
  In Graph API Explorer get a **Page** access token with `pages_manage_posts`,
  `pages_read_engagement`, `instagram_basic`, `instagram_content_publish`, then extend it to a
  long-lived token. `META_PAGE_ID` is the Page id; `META_IG_USER_ID` is the
  `instagram_business_account.id` of the Page.
- **Public media hosting** (needed by Instagram): in your Supabase project create a **public**
  Storage bucket `zyqentra-media`; set `SUPABASE_URL` and the `service_role` key.
- **TikTok**: create an app at developers.tiktok.com with the Content Posting API (Direct Post) and
  the `video.publish` scope, authorize your account, set `TIKTOK_ACCESS_TOKEN`. Until TikTok audits
  the app, posts are private (`SELF_ONLY`) and the account must be private; after the audit set
  `TIKTOK_PRIVACY_LEVEL=PUBLIC_TO_EVERYONE`. User tokens expire (about a day); refresh them before
  publishing.
- **Images and videos**: the marketer needs at least one media provider key in the Gateway's env,
  for example `GEMINI_API_KEY` (Veo video + Imagen), `FAL_KEY`, `OPENAI_API_KEY` or
  `RUNWAYML_API_SECRET`.

**Check the connections:** double-click `social-setup.cmd` to open the two files where tokens go, then `social-check.cmd` (or `npm run social:check`) to test each platform. It never prints a token. The agents read insights from `deploy/.env` (`ZYQENTRA_META_READ_TOKEN`, `META_PAGE_ID`, `META_IG_USER_ID`, `ZYQENTRA_TIKTOK_READ_TOKEN`); publishing uses `deploy/publishing.env`. `META_PAGE_ID` and `META_IG_USER_ID` are needed in both.

## Paid ads

The strategist writes ad plans (objective, audience, budget in LKR, duration, metric) and the
marketer makes the creatives and copy variants. You launch them in Meta Ads Manager or TikTok Ads
Manager: no agent can spend money.
