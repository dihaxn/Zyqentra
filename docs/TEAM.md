# The AI team

Eight OpenClaw agents share one Workboard and one content folder. You talk to them in the console
(**Chat**), watch what each is working on right now, including tasks the Lead handed out
(**Activity**), see who does what (**Team**), track work (**Board**), approve posts (**Content**),
approve ad spend (**Ads**) and answer customers (**Inbox**).

| Agent | Role | Tools on top of the minimal profile |
| --- | --- | --- |
| 🧭 `lead` | Project manager, your main contact. Plans, assigns, follows up, daily report. | Workboard, memory (read and save), delegate to the others (`sessions_send`, so each task runs with that agent's own tools), read the content queue |
| 📈 `strategist` | Marketing decisions: research, content calendar, briefs for SEO and Ads, reads results. | Web search/fetch, social, ad and search results (read-only), content queue (read) |
| 🎬 `marketer` | Posts, Reels, stories, carousels and ad creatives; queues them for approval. | `image_generate`, `video_generate`, `view_image`, content queue |
| 🔎 `seo` | Site audits, search results, keyword plans, exact page text and blog drafts as cards. | Web search/fetch, `zyqentra-seo` (audit, Search Console, PageSpeed; allowlisted sites, read-only) |
| 🎯 `ads` | Proposes boosts and campaigns, reads results, proposes pauses. Never spends. | `zyqentra-ads` (propose, list, results), content queue (read), social insights |
| 💬 `inbox` | Reads customer messages, drafts replies, records order details. Never sends. | `zyqentra-inbox` only. No web, no memory, no delegation, no Workboard; runs on a smaller model |
| 🛠️ `dev` | ZyoraERP issue triage, implementation plans, PR reviews. | `zyqentra-github` (no merge/push), web fetch |
| 🧪 `qa` | Checks, preview smoke tests, landing-page audits. | `zyqentra-qa`, `zyqentra-github` |

No agent has a shell, file writes, plugin or config changes, a browser, desktop control or
messaging channels. Configured in `scripts/gateway-config.mjs` (`TEAM`); tests check the limits.
In the console sidebar the crew is grouped as **Lead**, **Marketing** (strategist, marketer, SEO,
ads, inbox) and **Engineering** (dev, QA).

## Cards start by themselves

Every two minutes the console's background worker moves assigned **To do** cards to **Ready** and
asks the Workboard to start them. The Workboard starts at most three cards per pass and one card
per agent, skips an agent that already has a card running or in review, and keeps a card that
waits on another card until that one is done. Put a card in **Backlog** to keep it from starting.
Inbox work never comes from cards. Nothing an agent does from a card is published, spent or sent:
posts, ad proposals and replies still wait for you on the Content, Ads and Inbox pages. To stop
this, set `ZYQENTRA_AUTO_WORK=off` for the console (`deploy/publishing.env`) and restart it.

## Models: three tiers

| Tier | Default model | Who | Thinking |
| --- | --- | --- | --- |
| Plan | `anthropic/claude-opus-5-5` (falls back to the work model) | Lead, Strategist | high |
| Work | `anthropic/claude-sonnet-5-5` | Marketer, SEO, Ads, Dev, QA | medium |
| Light | `anthropic/claude-haiku-5-5` | Inbox, and the internal chatter below | low |

Internal chatter runs on the light model: session titles, summaries and activity recaps, the
summary written when a long conversation is compacted, and helper runs an agent starts for itself.
When the Lead hands work to another agent, that agent works on its own tier's model.

Change a tier in `deploy/.env` (or `.env` for `npm run gateway:dev`) and restart:
`ZYQENTRA_PLAN_MODEL`, `ZYQENTRA_WORK_MODEL`, `ZYQENTRA_LIGHT_MODEL`, and `ZYQENTRA_INBOX_MODEL`
for the Inbox agent alone. On a Claude Pro/Max plan the plan tier uses your limits fastest; set
`ZYQENTRA_PLAN_MODEL=anthropic/claude-sonnet-5-5` if you hit them.

## Memory

OpenClaw loads each agent's `MEMORY.md` at the start of every session and searches its
`memory/*.md` notes with `memory_search`. The agents have no file tools, so the `zyqentra-memory`
plugin gives them the writes: `zyqentra_memory_remember` (one line in `MEMORY.md`),
`zyqentra_memory_note` (today's notes) and `zyqentra_team_note` / `zyqentra_team_notes` (notes the
whole team shares, in the content folder at `team/notes.md`). They refuse phone numbers, email
addresses and keys. The Inbox agent has none of them. In Docker the files live in the
`openclaw-state` volume (`/home/node/.openclaw/team/<id>/`); edit or delete lines there if a memory is wrong.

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
| Daily 17:47 | lead | Team report: done, in progress, blocked, posts and ad proposals waiting for you, customers waiting, new leads |
| Monday 08:41 | strategist | Review last week's results, plan next week as cards for the marketer |
| Mon/Wed/Fri 10:13 | marketer | Produce and queue the posts assigned to it, fix rejected ones |
| Tue/Fri 09:23 | ads | Read ad results, propose pauses for weak campaigns and at most two new proposals |
| Thursday 08:17 | seo | Audit the sites, read search results, open at most three cards with exact fixes |
| Weekdays 09:07 | dev | Triage Zyora-erp issues and PRs |

Every run costs model tokens; the Team page shows each agent's running total.

## Content: from idea to published post

1. The strategist plans (cards assigned to `marketer`), or you ask the Lead / Marketer in Chat.
2. The marketer generates the image or video and calls `zyqentra_social_queue_post`. The post is
   saved as `pending` in the content folder (`.zyqentra-data/content`, or the `content` volume in Docker).
3. On the **Content** page you see the media and the caption for each platform. Edit the captions,
   pick platforms, then **Approve and publish**, or pick a time under **When** and **Approve and
   schedule**. Or **Reject** with a note: the marketer reads it (`zyqentra_social_list_posts`) and
   makes a new version.
4. The console publishes with the tokens in its own environment and records the links, or the error
   per platform. Failed platforms can be retried from **Needs attention**.

Formats: feed posts, Reels (Facebook, Instagram, TikTok), stories and image carousels of 2 to 10
images (Facebook and Instagram). Scheduled posts are published by the console's background pass,
so the console must be running at that time; a scheduled post can be published early or taken
back to "waiting for you".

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

## Paid ads: from proposal to running campaign

1. The Ads agent proposes a boost of a published post, a "send message" ad (WhatsApp, Messenger
   or Instagram) or a traffic ad with `zyqentra_ads_propose`: audience, daily budget, days, reason.
   The plugin refuses proposals above the caps.
2. On the **Ads** page you see the creative, the audience, the budget and what is left of the
   monthly cap. Lower the budget if you like, then **Approve**, or **Reject** with a note.
3. The console checks the caps again, creates the campaign switched off with a fixed total budget
   and an end date, then turns it on. If any step fails, the half-made campaign is deleted and
   the budget is released. **Pause** stops a running campaign at once.
4. The agent reads results and may propose a pause. It cannot raise a budget or extend dates:
   that is a new proposal.

Caps: `ZYQENTRA_ADS_DAILY_CAP` per campaign and `ZYQENTRA_ADS_MONTHLY_CAP` for everything, in
`ZYQENTRA_ADS_CURRENCY`. Also set an account spending limit in Meta Ads Manager. TikTok ads stay
manual.

## Customer messages: from message to reply

1. A customer writes on Messenger, Instagram or WhatsApp. Meta calls the webhook receiver, which
   checks Meta's signature. The conversation appears on the **Inbox** page.
2. About 20 seconds later the console asks the Inbox agent to draft. The agent reads the
   conversation, saves order details (`zyqentra_inbox_save_lead`) and writes a draft
   (`zyqentra_inbox_draft_reply`) labelled with what the message is about. It hands over to you,
   with the reason, for prices not in the company profile, payment, complaints or anything unclear.
3. **Draft mode** (default): you read the draft, edit it or write your own, and press **Send
   reply**. **Assisted mode** (`ZYQENTRA_INBOX_MODE=assisted`): short replies the agent labelled
   as a greeting, services, hours or collecting details send themselves, but only if the console's
   own check finds no price, percentage, commitment, payment detail or link to an unknown site.
4. The Lead's daily report lists customers still waiting and new leads, and opens a card per lead.

Replies are possible for 24 hours after the customer's last message. The inbox works only while
the console is running.

## Search (SEO)

The SEO agent audits allowlisted sites (titles, descriptions, headings, links, sitemap, robots,
structured data), reads Google Search Console and PageSpeed, and turns findings into cards with
the exact new text. It does not change any website: page changes go through a draft pull request
that a person merges.

Setup for all of this, step by step: [MARKETING-SETUP.md](MARKETING-SETUP.md).
