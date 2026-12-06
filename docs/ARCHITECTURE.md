# Architecture

```
 Team (browser, over Tailscale)              Team chat (optional: Telegram, WhatsApp, Slack…)
            │                                            │
            ▼                                            ▼
 ┌──────────────────────┐  WebSocket (token,   ┌───────────────────────────────────────────────────┐
 │ Zyqentra console     │  loopback only)      │ OpenClaw Gateway 2026.11.8 (pinned, unmodified)    │
 │ apps/console         │ ───────────────────▶ │  • Workboard plugin: boards, cards, proof          │
 │ Next.js 16: board,   │  allowlisted methods │  • Agent runtime (Claude via the Anthropic API)    │
 │ new card, move,      │                      │  • zyqentra-github ──▶ GitHub API                  │
 │ start agents         │                      │  • zyqentra-qa ──▶ Zyora-erp checkout, npm scripts │
 └──────────────────────┘                      │                └─▶ Chromium ──▶ zyoraerp.com       │
                                               │  • skills/: playbooks for the ZyoraERP project     │
                                               └───────────────────────────────────────────────────┘
```

## Data

- **Cards** live in the Workboard plugin's SQLite database in the Gateway state directory
  (`plugins/workboard/workboard.sqlite`). Status, priority, labels, `sourceUrl` (the GitHub issue or PR),
  notes, proof entries (test results) and run history are all on the card.
- **GitHub** stays the source of truth for code, issues and PRs. Cards link to them; agents comment on them.
- Nothing is copied into the ERP's Supabase database.

## Flows

**New work.** Someone adds a card in the console, or asks an agent in chat; the `zyora-new-work` skill
creates the GitHub issue and the card together.

**PR testing.** An agent following `zyora-pr-check` reads the PR (`zyqentra_github_pull_request_status`),
runs `zyqentra_run_checks` on its branch (fetch, `npm ci`, `npm run verify` in a dedicated checkout),
smoke-tests the Vercel previews (`zyqentra_smoke_test`), records proof on the card (`workboard_proof`),
comments on the PR and moves the card to *In review* or *Blocked*. People merge.

**Marketing.** `zyora-marketing-page` turns a brief into approved copy on a card, then a draft PR,
then audits the preview (`zyqentra_page_audit`, `zyqentra_smoke_test`).

**Reports.** `zyora-daily-report` summarises merged PRs, failing checks, blocked cards and new bugs.
Schedule it with OpenClaw's cron (`openclaw cron add`) to post to the team chat each morning.

**Marketing.** Agents write `pending` records into the shared content folder (posts, ad
proposals, draft replies, leads); the console, which alone holds the publishing, ads and messaging
tokens, acts after a signed-in person approves. One writer per file, atomic writes, lock files.

```
 Customer ─▶ Messenger / Instagram / WhatsApp ─▶ Meta webhook
                                                     │ signed
                                                     ▼
                               Supabase Edge Function (deploy/supabase) ─▶ events table
                                                                              │ fetched every 30 s
 content folder                                                               ▼
   posts/  media/        ◀── Marketer queues ──┐              ┌──────────────────────────┐
   ads/                  ◀── Ads proposes ─────┤   Gateway    │ Console background pass   │
   inbox/threads/        ◀──────────────────────────────────── │  saves messages, wakes   │
   inbox/drafts/ leads/  ◀── Inbox drafts ─────┘   (agents)   │  the Inbox agent,        │
                                                              │  publishes due posts,    │
   Content / Ads / Inbox pages: a person approves ──────────▶ │  refreshes ad results    │
                                                              └───────────┬──────────────┘
                                                                          ▼
                                                 Meta Graph, Marketing and messaging APIs, TikTok
```

The background pass starts with the console (`apps/console/instrumentation.js`,
`lib/worker.mjs`). Set `ZYQENTRA_WORKER=off` to stop it.

## Why not fork OpenClaw

OpenClaw ships several releases a week and is a large monorepo (native apps, Rust crates, ~200 extensions).
Plugins, skills and the Gateway protocol are its supported extension points, so pinning a release and
building on top keeps upstream security fixes one version bump away. If a core change is ever needed,
send it upstream as a pull request.
