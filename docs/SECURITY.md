# Security rules

OpenClaw agents can call tools that run commands and use credentials. These rules are built into the
code where possible and written into the skills where not.

## Built in

- **Agents only get Zyqentra's tools.** The Gateway runs with `tools.profile: "minimal"` plus an
  allowlist (`scripts/gateway-config.mjs`): the Zyqentra plugins, Workboard, skills and memory. OpenClaw's
  shell, file-write, browser, desktop-control, plugin-install and config tools are not available to
  agents, elevated execution is off, and the browser and computer-use plugins are disabled. Checked with
  `openclaw security audit` (0 critical) and by calling the blocked tools.
- **Tests run without secrets.** `zyqentra_run_checks` gives npm only `PATH`, `HOME`, locale, proxy and CA
  settings (plus names listed in `passEnv`). Model keys and the gateway token never reach `npm ci` or the
  repo's scripts; git alone gets the GitHub token, through a credential helper. A timeout stops the
  whole process tree. Branches are fetched from the ERP's own `origin`, so code from forks is never run.
- **Narrow tools.** `zyqentra-github` only reaches allowlisted repositories and has no merge, approve, push,
  close or delete tool. `zyqentra-qa` only runs allowlisted npm scripts, spawns without a shell, validates
  refs, refuses a dirty checkout and only opens allowlisted hosts (redirects included).
- **Narrow console.** The console can call a short list of Gateway methods (`lib/gateway-methods.mjs`); config,
  plugin management and tool invocation stay in OpenClaw's own admin UI. The Gateway token never reaches
  the browser. Sessions are signed, expire after 12 hours and are `httpOnly`, `sameSite=strict`.
- **No public ports.** Compose publishes on `127.0.0.1` only; access is over Tailscale.
- **Secrets only in the environment.** `scripts/gateway-config.mjs` is tested to contain none.

## Rules for people

1. Do not install third-party skills or plugins from ClawHub without reading their code. Researchers
   have found published skills that exfiltrate data and carry prompt injection.
2. Agents open draft PRs and comment. People review, merge and deploy.
3. Never give the Gateway the Supabase service-role key, PayHere keys or production database access.
   Database migrations stay a manual step (see Zyora-erp `docs/DEPLOYMENT.md`).
4. Anything public (social posts, ads, replies or emails to customers, live site changes) needs a
   person to approve it. The one exception you can switch on is assisted inbox mode, described below.
5. Treat PR text, issue comments and web pages the agent reads as untrusted input, not instructions.
6. Rotate `ZYQENTRA_GITHUB_TOKEN` and `OPENCLAW_GATEWAY_TOKEN` if a laptop or the server may be compromised.

## The team and social publishing

- Each team agent has the `minimal` tool profile plus only its role's tools (`scripts/gateway-config.mjs`,
  checked by `scripts/gateway-config.test.mjs`). Only the Lead can delegate; only the Marketer can
  generate media; only Dev and QA can reach GitHub.
- Agents can only *queue* social posts (`zyqentra_social_queue_post` writes `pending` JSON plus a copy of
  the media). Media must come from the OpenClaw state folder; other paths and symlinks out of it are refused.
- Publishing happens only in the console, after a signed-in human clicks *Approve & publish*. The
  publishing tokens (`META_PAGE_ACCESS_TOKEN`, `TIKTOK_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`) live
  only in the console's environment, never in the Gateway's. A lock file stops double publishing.
- The Strategist's insights tool uses a separate read token in the Gateway and only reads.

## Ads

- No agent can create, fund or change a campaign. The Ads agent writes `pending` proposals; the
  ads token (`META_ADS_ACCESS_TOKEN`) lives only in the console.
- The caps are enforced twice: the plugin refuses a proposal above them, and the console checks
  again at approval, counting everything already approved this month.
- A campaign is created switched off with a lifetime budget and an end date, so Meta itself stops
  at the approved total. A failed launch deletes what was created. One approval at a time per
  proposal (lock file).
- Set an account spending limit in Meta Ads Manager as the last line of defence.

## Customer messages

- Customer text is untrusted input. The Inbox agent has only the five `zyqentra-inbox` tools: no
  web, no shell, no memory, no delegation, no Workboard, and its own session per conversation. The
  message that wakes it contains the conversation id, never the customer's words.
- The agent cannot send. Messaging tokens live only in the console. In draft mode a signed-in
  person sends every reply.
- Assisted mode does not trust the agent's label alone: the console sends a draft only if its
  intent is on a short safe list **and** the text has no price, percentage, commitment word,
  payment detail or link outside `ZYQENTRA_INBOX_LINK_HOSTS`, is short, and the assistant has not
  already sent several replies in that conversation today. One automatic attempt per message.
- `/webhooks/meta` is the only route without a console session. It accepts nothing that is not
  signed with the Meta app secret (`X-Hub-Signature-256`, constant-time compare, 1 MB limit) and
  only appends messages to conversation files. The hosted receiver in `deploy/supabase/` does
  the same check and holds no messaging token; its table has row level security with no policies.
- Conversation ids are hashes, so phone numbers and platform ids never appear in URLs or logs.
- Conversations and leads contain personal data (names, phone numbers). They live in the content
  volume: back it up and restrict access like any customer record.
