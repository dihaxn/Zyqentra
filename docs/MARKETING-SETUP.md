# Marketing team: what you need to set up

The marketing team is built. Each part switches on when you give it the account access below.
Until then the agents still plan, write and queue work; the Content, Ads and Inbox pages show
what is not connected yet.

Do the steps in this order. Steps 1 to 3 need no outside approval.

Where settings go:

- **Gateway settings** (`deploy/.env`, or `.env` for local runs): read-only tokens the agents use.
- **Console settings** (`deploy/publishing.env`, or `apps/console/.env.local`): tokens that can
  publish, spend or message. Agents never see these.

After changing settings, restart: `zyqentra-docker.cmd` on Windows, or
`docker compose -f deploy/docker-compose.yml up -d --build`.

## 1. Tell the team about the business (10 minutes)

Fill in every `<fill in>` in `team/COMPANY.md`: website, phone, email, working hours, services,
"starting from" prices, how an order works, and the questions customers ask most.

This matters most for the Inbox agent. It only states facts written there. Anything missing, it
hands to you instead of guessing.

## 2. Meta business basics

In [Meta Business Suite](https://business.facebook.com) check that one business portfolio holds:

- the Facebook Page (`facebook.com/zyqentralabs`);
- an Instagram **professional** account linked to the Page (create one if there is none);
- an ad account with a payment method;
- business verification started (Settings, Business info). It takes days, so start now.

In Ads Manager, set an **account spending limit** (Billing, Payment settings). That is Meta's own
hard stop and works whatever our software does.

## 3. One Meta app and one token

1. At [developers.facebook.com](https://developers.facebook.com), create an app of type
   **Business** inside your business portfolio.
2. Add the products you will use: Facebook Login for Business, Instagram, Marketing API,
   Messenger, WhatsApp.
3. In Business settings, Users, **System users**, add a system user (Admin), give it the Page,
   the Instagram account, the ad account and the app, and generate a token with:
   `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`, `pages_manage_metadata`,
   `pages_messaging`, `pages_manage_ads`, `instagram_basic`, `instagram_content_publish`,
   `instagram_manage_messages`, `ads_read`, `ads_management`, `business_management`,
   `whatsapp_business_messaging`, `whatsapp_business_management`.
   A system user token does not expire like a personal one.
4. From that token get the **Page** token: open
   `https://graph.facebook.com/v25.0/me/accounts?access_token=<system user token>` and copy the
   `access_token` and `id` of the Page.

Keep the tokens in a password manager. Never paste them into a chat, a card or a commit.

## 4. Posts, Reels, stories, carousels

Console settings:

```
META_PAGE_ID=<Page id>
META_PAGE_ACCESS_TOKEN=<Page token>
META_IG_USER_ID=<instagram_business_account id of the Page>
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role key>
```

Instagram fetches media from a public address, so create a **public** Storage bucket named
`zyqentra-media` in the Supabase project.

Gateway settings, so the Strategist can read results (read-only):

```
ZYQENTRA_META_READ_TOKEN=<Page token>
META_PAGE_ID=<Page id>
META_IG_USER_ID=<Instagram id>
```

Try it: ask the Marketer in Chat for a post, approve it on the Content page. To schedule, pick a
time under **When** before approving. Scheduled posts go out only while the console is running.

## 5. SEO

1. Verify the sites in [Google Search Console](https://search.google.com/search-console).
2. In Google Cloud, create a service account, enable the Search Console API, download its JSON
   key, and add the service account's email as a user of each property (Restricted is enough).

Gateway settings:

```
ZYQENTRA_SEO_HOSTS=zyoraerp.com,*.zyoraerp.com,<your agency site>
ZYQENTRA_GSC_SITES=sc-domain:zyoraerp.com
ZYQENTRA_GSC_CREDENTIALS=<the JSON key on one line, or base64 of it>
```

Site audits work without Search Console. Also worth doing by hand: a Google Business Profile for
Zyqentra Labs, the biggest single win for local searches.

## 6. Ads and boosts

Console settings:

```
META_ADS_ACCESS_TOKEN=<system user token>
META_AD_ACCOUNT_ID=<ad account number>
META_WHATSAPP_NUMBER=<business WhatsApp number, digits only, for "send WhatsApp message" ads>
ZYQENTRA_ADS_CURRENCY=LKR
ZYQENTRA_ADS_DAILY_CAP=1500
ZYQENTRA_ADS_MONTHLY_CAP=20000
```

Set the caps to what you are willing to spend; the defaults are placeholders, not advice. The
currency must be the ad account's currency.

Gateway settings, so the Ads agent can read results: add `ads_read` to the read token and set
`META_AD_ACCOUNT_ID`.

How it works: the Ads agent proposes a boost or a campaign on the **Ads** page with the
audience, budget, dates and reason. You can lower the budget, approve or reject. On approval the
console creates the campaign switched off, with a fixed total budget and an end date, then turns
it on. Meta itself stops it at that total. **Pause** stops it at once.

## 7. Inbox: Messenger, Instagram, WhatsApp

Customer messages have to reach the console, which is private. A small public receiver takes
them from Meta and the console collects them every 30 seconds.

### 7a. The receiver (once)

In your Supabase project:

1. Run `deploy/supabase/meta-webhook-events.sql` in the SQL editor.
2. Deploy `deploy/supabase/functions/meta-webhook` as an Edge Function named `meta-webhook`
   with JWT verification **off** (Meta signs requests its own way; the function checks that).
3. Give it the Meta app secret and verify token. Either set them as the function's secrets
   (`META_APP_SECRET` from Meta app, App settings, Basic; `META_WEBHOOK_VERIFY_TOKEN`, any long
   random string), or let `whatsapp-inbox.cmd` store them in the locked `meta_webhook_settings`
   table (see 7d). Opening the callback URL in a browser shows `ready` once it is set up.

Console settings:

```
META_APP_SECRET=<same app secret>
META_WEBHOOK_VERIFY_TOKEN=<same random string>
ZYQENTRA_INBOX_EVENTS_TABLE=meta_webhook_events
ZYQENTRA_INBOX_MODE=draft
```

The callback URL for the next steps is
`https://<project>.supabase.co/functions/v1/meta-webhook`, with your verify token.

### 7b. Messenger

In the Meta app, Messenger, Settings: add the callback URL, subscribe the Page to `messages`,
`messaging_postbacks` and `message_echoes`. The Page token from step 4 already sends replies.
Message the Page from another account: the conversation appears on the **Inbox** page with a
draft about a minute later.

### 7c. Instagram messages

In the Instagram app, Settings, Messages and story replies, Message controls, allow access to
messages for connected tools. In the Meta app, subscribe Instagram to `messages`. Instagram
messaging needs **App Review** for `instagram_manage_messages`: submit a short screen recording
of the Inbox page receiving and answering a message.

### 7d. WhatsApp

First decide the number, because a number on the WhatsApp API cannot also be used in the normal
WhatsApp app:

- **Keep the phone app and add the API** (coexistence): needs the WhatsApp Business app in use
  for at least 7 days and sign-up through a Meta partner's flow.
- **A new number for the business line**: simplest. Put it on the Page.
- **Move the current number to the API**: you lose the phone app on that number.

Then, in the Meta app, WhatsApp, API setup: register the number, add a payment method, subscribe
the WhatsApp Business Account to `messages` (and `smb_message_echoes` with coexistence).

The quick way, once `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and the Supabase values
are in `deploy/publishing.env`: copy the App secret (Meta app, App settings, Basic, Show), then
double-click `whatsapp-inbox.cmd`. It saves the secret, sets up the receiver, makes the app listen
for `messages` and `smb_message_echoes`, subscribes the business account and restarts the console.
`whatsapp-inbox.cmd --mode assisted` also turns on automatic safe replies; `--check` only reports.
The receiver drops WhatsApp messages for any other number on the same Meta app.

Console settings:

```
WHATSAPP_ACCESS_TOKEN=<system user token>
WHATSAPP_PHONE_NUMBER_ID=<phone number id from API setup, not the phone number>
```

### How the inbox behaves

- **Draft mode** (default): the Inbox agent writes a reply and saves the order details it has so
  far. Nothing is sent until you press **Send reply**. You can edit the draft or write your own.
- **Assisted mode** (`ZYQENTRA_INBOX_MODE=assisted`): greetings, the service list, opening hours
  and "what do you need?" questions send themselves. Anything about prices, orders, payment,
  complaints, links to other sites, or long replies still waits for you. Switch to it after a
  couple of weeks of drafts you would have sent unchanged.
- Replies are allowed for 24 hours after the customer's last message. After that the page tells
  you to answer from the app.
- The inbox only works while the console is running. For an always-on inbox, run Zyqentra on a
  small server (`docs/DEPLOYMENT.md`) and use an API key for the agents, not the Pro/Max plan token.
- **ZyoraERP lead questions** (`whatsapp-inbox.cmd --mode assisted --lead-bot`, after running
  `deploy/supabase/whatsapp-leads.sql` once): the receiver itself asks every new chat on the
  number a few questions (shop type, name, outlets, billing users, city, main need), then offers
  the free trial link or a demo time. It runs day and night, even while the console is off, and
  saves the answers in the locked `whatsapp_leads` table. While a chat is in those questions the
  Inbox agent stays out of it. The bot stops on a chat for good when the customer asks for a
  person, gives two answers it cannot read, finishes the questions, or when you reply from the
  WhatsApp Business app. It asks in Singlish, or in Tamil when the first message is in Tamil
  script or romanised Tamil; customers can send "Tamil" or "Sinhala" at any step to switch, and the
  answers are saved in the same Singlish values either way (the `lang` column says which). Have a
  native Tamil speaker read the Tamil lines before switching it on. Turn off the app's own greeting and away messages so customers do not get
  both. `--lead-bot-off` stops it. Question wording and offer facts live in
  `deploy/supabase/functions/meta-webhook/lead-flow.ts`; keep them in line with zyoraerp.com.
- Customer names, numbers and messages are stored in the content volume. Your website's privacy
  policy should say that messages are handled with the help of an assistant; Meta asks for a
  privacy policy URL on the app.

## What stays manual

- TikTok messages and TikTok ads (no suitable API).
- Google Business Profile posts (the SEO agent writes them, you paste them).
- Website changes: the SEO agent writes the exact new text on a card; changes go through a pull
  request that a person merges.
- Recording real product screens for Reels. The Marketer builds hooks and captions around clips
  you record.
