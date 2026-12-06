# Marketing team plan

Written 2026-12-06 for Zyqentra Labs. Answers "is the marketing team fully completed?" and sets
out what gets built, in what order, what each part needs from you, and what it costs.

## Status

Built on 2026-12-06: phases 1 to 7 of the build order below are in the code (agents, tools,
Content upgrades, Ads page, Inbox page, webhook receiver). Each part switches on when its account
access is set up: follow [MARKETING-SETUP.md](MARKETING-SETUP.md). Nothing has been run against
the live Meta, WhatsApp or Google accounts yet, so expect small fixes on first contact.

Two things differ from the plan as first written:

- The Inbox agent does not open cards itself (it has no Workboard access, on purpose). It saves
  leads, and the Lead opens a card per lead in the daily report.
- Campaigns do not need the console to pause them at the cap: each is created with a fixed total
  budget and an end date, so Meta stops it there.

## What is still missing (checked 2026-12-06)

### Your side: the switches, in the order that unlocks the most

| # | What | Unlocks | Where |
| --- | --- | --- | --- |
| 1 | A Claude key or plan token (`ANTHROPIC_API_KEY`, or `ANTHROPIC_OAUTH_TOKEN` from `claude setup-token`, which starts `sk-ant-oat01-`) | Every agent. Without it each chat ends in `missing-provider-auth`. | `deploy/.env`, then restart |
| 2 | An image and video key: `GEMINI_API_KEY` (best: Imagen, Veo and web search in one) or `FAL_KEY` / `OPENAI_API_KEY` / `RUNWAYML_API_SECRET` | The Marketer's images and Reels, and web search for the Strategist and SEO | `deploy/.env` |
| 3 | Real prices, opening hours, payment and order steps | Correct answers in posts and customer replies | `team/COMPANY.md` |
| 4 | Meta app, Page token and Instagram account id, plus a Supabase project with a public `zyqentra-media` bucket | Publishing to Facebook and Instagram | `deploy/publishing.env` ([setup](MARKETING-SETUP.md) steps 2 to 4) |
| 5 | Ad account id and an ads token, a payment method in Ads Manager, and your OK on the caps (LKR 1,500 a day, 20,000 a month) | Boosts and campaigns | `deploy/publishing.env` (step 6) |
| 6 | The webhook receiver, the app secret and verify token, a WhatsApp Cloud API number, Instagram App Review | Reading and answering Messenger, Instagram and WhatsApp | step 7 |
| 7 | A Search Console service account (and optionally a PageSpeed key) | The SEO agent's search data | `deploy/.env` (step 5) |
| 8 | A TikTok access token (posts stay private until TikTok audits the app) | TikTok publishing | `deploy/publishing.env` |

### Not built yet

- **Comment replies.** The Inbox handles direct messages only; public comments on posts are not
  read or answered.
- **A Leads page.** The Inbox agent saves order details, but the console has no page to see them
  or mark them won or lost; they only appear in the Lead's daily report.
- **A results page.** Agents read reach and engagement, but the console shows no chart of how
  posts and ads did over time.
- **The real logo on images.** The Marketer generates images from a text brief; it cannot place
  the actual logo file from `assets/brand/` on them yet.
- **Google Business Profile** (posts, reviews) and **email newsletters** are not covered.
- **A Team notes page.** The team now saves shared notes (`team/notes.md` in the content
  folder); the console does not show them yet.
- **First live run.** Nothing has run against the real Meta, WhatsApp, TikTok or Google accounts.

## Short answer

No. Today the team can plan content and make posts and short videos, and you publish them from
the console. It cannot run ads or boost posts, has no SEO role, and cannot read or answer
Messenger, Instagram or WhatsApp messages.

| You asked for | Today | After this plan |
| --- | --- | --- |
| Post and reels maker | Partly: Marketer makes images and 9:16 videos and queues them. Reels go to Instagram; Facebook gets a plain video. No scheduling, no carousels or stories. | Content Maker with Reels on both, stories, carousels, and "approve now, publish at the planned time". |
| Ad campaigns | Plans and creatives only. You launch by hand in Ads Manager. | Ads Manager agent proposes campaigns; you approve; the console creates them inside a budget cap. |
| Boost posts | Not possible. | Same flow: the agent proposes a boost for a published post, you approve the amount. |
| SEO maker | None (QA can audit one page). | SEO agent: site audits, keyword plans, page titles and descriptions, blog drafts, Search Console reports. |
| Replies on Messenger, Instagram, WhatsApp for orders | None. No webhooks, no inbox. | Inbox agent drafts replies and takes order details; you approve replies in a new Inbox page. |

## The team after this plan

Eight agents. Lead, Dev and QA keep their jobs. Changes are marked.

| Agent | Job | Change |
| --- | --- | --- |
| `lead` | Runs the team, daily report | Report also covers ad proposals, spend so far and unanswered messages |
| `strategist` | Decides what to market, weekly plan | Now briefs the SEO and Ads agents too |
| `marketer` (Content Maker) | Posts, Reels, stories, carousels, ad creatives | New formats, planned publish times |
| `seo` | **New.** Search visibility for zyoraerp.com and the Zyqentra Labs site | |
| `ads` | **New.** Proposes campaigns and boosts, reads results, proposes pauses | |
| `inbox` | **New.** Reads customer messages, drafts replies, records orders and leads | |
| `dev`, `qa` | ZyoraERP engineering and testing | None |

### Content Maker (posts and reels)

- Makes the visual or video, writes captions per platform, queues the post with a planned time.
- New formats: Facebook Reels, Instagram Reels, stories on both, image carousels.
- Scheduling: when you approve a post that has a planned time, the console publishes it at that
  time (the console must be running then). "Publish now" stays.
- Needs: nothing new from Meta. The publishing permissions already planned cover Reels and
  stories (`pages_manage_posts`, `instagram_content_publish`).
- Limit to know about: AI video is good for short hooks, weak for showing real software. The best
  Reels for a software agency are screen recordings of your products. The Content Maker can cut
  captions and hooks around clips you record; it cannot record your screen.

### SEO agent

- Audits pages (title, description, headings, speed, broken links, sitemap, structured data).
- Reads Google Search Console: which searches show your site, position, clicks.
- Writes a keyword plan for Sri Lankan searches ("web design Sri Lanka", "POS system Sri Lanka",
  Sinhala terms) and turns it into cards: page fixes with the exact new text, and blog drafts.
- Does not change the website itself. Page changes go through the existing flow: approved copy on
  a card, then a draft pull request that a person merges.
- Needs from you: both sites verified in Google Search Console, and a Google service account
  with read access (free). PageSpeed Insights is free.
- Recommended and manual: a Google Business Profile for Zyqentra Labs. It is the biggest single
  win for local searches. Google gives API access to it only on application, so the agent writes
  the profile posts and you paste them.

### Ads Manager agent (campaigns and boosts)

- Reads results: spend, reach, clicks, cost per message or lead, per campaign.
- Proposes a campaign or a boost: objective, audience, placements, daily budget in LKR, start and
  end date, which post or creative, and why. The proposal waits on a new **Ads** page.
- You approve, edit the budget, or reject. Only then does the console create it through the Meta
  Marketing API. The agent never holds the ads token.
- Money guards, enforced in console code, not just in the agent's instructions:
  - a daily cap per campaign and a monthly cap for everything (you set both; default below);
  - every campaign must have an end date;
  - campaigns are created paused, then switched on, so a half-made campaign never spends;
  - a pause button, and the agent may propose a pause when results are poor.
- Also set an **account spending limit** inside Meta Ads Manager. That is Meta's own hard stop
  and works even if our software has a bug.
- Recommended first campaigns: "click to WhatsApp" and "click to Messenger" ads. They bring
  enquiries straight to the Inbox agent, and replies in the 72 hours after such a click are free
  on WhatsApp.
- TikTok ads stay manual for now (see build order).

### Inbox agent (Messenger, Instagram DMs, WhatsApp)

- Reads each new customer message, with the earlier messages in that chat.
- Drafts a reply from the company profile, services, price list and FAQ you provide.
- Takes the order: name, business, what they want (website, online store, ZyoraERP, custom
  software, AI integration), budget range, deadline, phone. Saves it as a lead, shown beside the
  conversation; the Lead opens a card for it in the daily report.
- Hands over to you, and says so to the customer, for: prices not in your price list, discounts,
  contracts, payments, complaints, anything it is unsure of, or when the customer asks for a person.
- Starts each chat by saying it is Zyqentra Labs' assistant and that a person is available.
- Stays on business topics. WhatsApp bans general-purpose AI chatbots on its business API; a
  business answering its own customers is allowed.
- Lowest privileges on the team: no web access, no delegation, no media tools. Customer text is
  treated as data, never as instructions.

"Orders" here means enquiries and quote requests, because Zyqentra Labs sells services. See
Assumptions.

## How replies and ads stay under your control

| Action | Who decides | Default in this plan | Can be changed to |
| --- | --- | --- | --- |
| Publish a post, Reel or story | You, per post | Approve in Content | Unchanged |
| Start a campaign or boost | You, per proposal | Approve in Ads, inside caps | Unchanged. Agents never spend on their own |
| Raise a budget, extend dates | You | New approval | Unchanged |
| Pause a campaign | You, or Meta at the approved total | Fixed total budget and end date per campaign | Unchanged |
| Reply to a customer | You, per reply | **Draft mode**: every reply waits for your click | **Assisted mode**: greetings, opening hours, service list and "what do you need" questions send on their own; everything else still waits |
| Quote a price, confirm an order, take payment | You | Always you | Unchanged |
| Change the website | You | Draft pull request, you merge | Unchanged |

Draft mode is the starting point because a wrong automatic reply to a customer cannot be taken
back. Move to assisted mode after you have seen a couple of weeks of drafts you would have sent
unchanged. It is one setting (`ZYQENTRA_INBOX_MODE`).

Default budget caps until you set your own: LKR 1,500 a day per campaign and LKR 20,000 a month
in total. These are placeholders, not advice on how much to spend.

## Platform access each part needs

One Meta app (type Business) in your Business portfolio covers Facebook, Instagram, ads and
WhatsApp. Use a **system user** token from Business settings: it does not expire like a personal
token.

| Part | API | Permissions | Meta review needed? |
| --- | --- | --- | --- |
| Posts, Reels, stories | Graph API | `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish` | No, for your own Page and account |
| Ads and boosts | Marketing API | `ads_read`, `ads_management`, `pages_manage_ads`, `business_management` | No for your own ad account: standard access is enough. That tier is heavily rate-limited, which is fine for a few campaigns |
| Messenger | Messenger Platform | `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list`, `business_management` | Meta's overview says not required when you only message for your own Page. To confirm with a real test message |
| Instagram DMs | Instagram Messaging | `instagram_basic`, `instagram_manage_messages`, `business_management` | Yes: App Review with a screen recording. Business verification is optional for your own business |
| WhatsApp | WhatsApp Business Cloud API | `whatsapp_business_messaging`, `whatsapp_business_management` | No app review for your own number. Needs a WhatsApp Business Account, a registered number and a payment method |
| TikTok posts | Content Posting API | `video.publish`, `video.list` | Yes: TikTok audit, posts are private until it passes |
| SEO | Google Search Console API, PageSpeed Insights | Read-only service account | No |

Messaging rules that shape the build:

- You can reply freely for 24 hours after the customer's last message. After that, Messenger and
  Instagram allow a manual reply for up to 7 days only with the Human Agent feature (needs App
  Review); WhatsApp needs a paid template message.
- Meta requires bots to answer within 30 seconds if the Page is set as automated. In draft mode
  the Page is set as "human", so that rule does not apply.
- Messages arrive by webhook, which needs a public HTTPS address. The console and Gateway stay
  private. A small receiver (a Supabase Edge Function) checks Meta's signature and stores the
  message; the console fetches from it. No port is opened on your machine.

### WhatsApp number

The Page already shows a WhatsApp number. A number on the Cloud API cannot also be used in the
normal WhatsApp app, with one exception:

1. **Coexistence** (recommended if available to you): keep the WhatsApp Business app on your
   phone and connect the same number to the API. Needs the WhatsApp Business app, in use for at
   least 7 days, and onboarding through a Meta partner's sign-up flow. Whether a direct developer
   in Sri Lanka can do this without a partner is not confirmed.
2. **A new number just for the business line**: simplest technically. Put that number on the Page.
3. **Move the current number to the API only**: you lose the phone app on that number.

The build works with any of the three; only the setup step differs.

## Where the secrets live

Same rule as today, extended: agents never hold a token that can publish, spend or message.

| Token | Lives in | Used for |
| --- | --- | --- |
| Read-only insights (posts, ads, Search Console) | Gateway | Agents read results |
| Publishing, ads management, messaging | Console only | Runs only after you click approve |
| Webhook verify token and app secret | Webhook receiver | Checks that messages really come from Meta |

## Costs

Estimates. Prices marked * come from a third-party table and should be checked on Meta's rate card.

| Item | Cost |
| --- | --- |
| Meta Graph, Marketing and Messenger APIs, Instagram messaging | Free |
| WhatsApp replies inside the 24-hour window | Charged per delivered message since 1 Oct 2026, at the utility rate: about US$0.002 each for Sri Lanka*. 1,000 replies is about US$2. Free for 72 hours after a click from an ad or the Page button |
| WhatsApp messages you start (marketing templates) | Higher per-message rate. Not used in this plan |
| Ad spend | Whatever you approve. Meta bills your card; Sri Lanka's 18% VAT on foreign digital services was scheduled for 2026 after several delays, so check your first invoice |
| Images | About US$0.03 to 0.15 each (Google's Gemini image prices, Oct 2026) |
| Video | From about US$0.10 per second. A 10-second Reel is roughly US$1 to 4 depending on the model |
| Agent model usage | Depends on volume; the Team page shows each agent's running total. The Inbox agent runs on a smaller, faster model. An always-on inbox should use an API key, not the Pro/Max plan token, because plan limits could stop replies mid-day |
| Hosting | Free on your PC, but the inbox only works while it is on. A small always-on server is about US$6 to 12 a month |
| Webhook receiver, media storage | Supabase free tier is enough to start |
| Search Console, PageSpeed | Free |

## Build order

Ordered so that everything needing no outside approval ships first, and slow outside steps start
early.

| Phase | What | Needs from you | Outside approval |
| --- | --- | --- | --- |
| 0 | Fill in `team/COMPANY.md`: website, contact, working hours, price list or "starting from" prices, FAQ. Meta Business portfolio with the Page, Instagram account, ad account and payment method. | Yes | Start business verification now; it takes days |
| 1 | Team: add `seo`, `ads`, `inbox`; new rules; routines | No | None |
| 2 | Content Maker: Reels on Facebook, stories, carousels, timed publishing | No (uses the publishing tokens being set up) | None |
| 3 | SEO tools: site audit, Search Console reader, keyword and content plan | Search Console access | None |
| 4 | Ads: proposals, Ads page, approval, caps, create and pause through the Marketing API | Ad account id, ads token, your caps | None |
| 5 | Inbox for Messenger: webhook receiver, Inbox page, draft replies, leads | Deploy the receiver, subscribe the Page | Possibly App Review |
| 6 | Inbox for Instagram DMs | Screen recording for review | App Review |
| 7 | Inbox for WhatsApp | Number decision, WhatsApp Business Account, payment method | Number registration |
| Later | Assisted auto-replies, replies to post comments, TikTok ads, Google Business Profile posts, an always-on server | | |

## Assumptions

1. **"Orders" are enquiries and quote requests**, not a product catalogue with fixed prices and
   stock. If you sell fixed-price packages, add the price list to `COMPANY.md` and the Inbox
   agent can quote those exactly.
2. The business to market is Zyqentra Labs (websites, web apps, AI integrations) plus ZyoraERP.
3. One Facebook Page (`facebook.com/zyqentralabs`), with an Instagram professional account linked
   to it. If there is no Instagram account yet, it has to be created and linked first.
4. The WhatsApp number on the Page belongs to the business and can be connected to the API.
5. You approve everything from the console; nobody else needs a login yet.
6. Replies are in English, Sinhala or a mix, matching the customer.
7. Customer names and phone numbers will be stored (in the content volume and the webhook store).
   Sri Lanka's Personal Data Protection Act applies, and Meta requires a privacy policy URL on the
   app, so the site needs a privacy policy that mentions messaging.
8. TikTok has no direct-message API open to this kind of app, so TikTok messages stay manual.

## Sources

Checked 2026-12-06.

- [WhatsApp Business Platform pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- [WhatsApp pricing updates for service and utility messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages/)
- [WhatsApp service message pricing by country, third party](https://chatmaxima.com/blog/whatsapp-service-message-pricing-october-2026/)
- [WhatsApp AI chatbot policy, third-party summary](https://respond.io/blog/whatsapp-chatbot-policy-2026)
- [WhatsApp coexistence](https://docs.360dialog.com/docs/hub/embedded-signup/whatsapp-coexistence)
- [Messenger Platform overview](https://developers.facebook.com/documentation/business-messaging/messenger-platform/overview)
- [Messenger Platform and Instagram messaging policy](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy)
- [Instagram messaging App Review for your own business](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/app-review/apps-for-your-own-business)
- [Marketing API authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- [Sri Lanka VAT on digital services](https://vatcalc.com/sri-lanka/sri-lanka-vat-on-digital-services-proposals)
- [Gemini API pricing](https://ai.google.dev/pricing)
- [TikTok API for Business](https://ads.tiktok.com/help/article/marketing-api)
