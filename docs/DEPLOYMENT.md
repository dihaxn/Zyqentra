# Deployment

One small Linux server (2 vCPU, 4 GB RAM is enough; `npm run verify` on the ERP is the heaviest job)
running Docker and Tailscale. Both services listen on the server's loopback only.

> Status: the Compose files have not yet been built on a real server. Everything they run was tested
> on its own: the plugins loaded from the same folder layout the image uses, the console against a live
> Gateway, `zyqentra_run_checks` against Zyora-erp. Expect small fixes on the first `docker compose build`.

## 1. Tokens

| Secret | Where to get it | Scope |
| --- | --- | --- |
| `OPENCLAW_GATEWAY_TOKEN` | `openssl rand -hex 32` | Full operator access to the Gateway: treat like a root password |
| `ANTHROPIC_API_KEY` | console.anthropic.com | Set a monthly spend limit on the key |
| `ZYQENTRA_GITHUB_TOKEN` | GitHub → Settings → Developer settings → Fine-grained token | Only `dihaxn/Zyora-erp` (+ `dihaxn/zyqentra`): Issues RW, Pull requests RW, Contents R, Checks R, Commit statuses R, Deployments R |
| `CONSOLE_PASSWORD` | `openssl rand -hex 16`, share in your password manager | Console sign-in |
| `CONSOLE_SESSION_SECRET` | `openssl rand -hex 32` | Signs console sessions |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Vercel → project → Settings → Deployment Protection | Optional, only if previews are protected |

## 2. First start

```bash
git clone https://github.com/dihaxn/zyqentra.git && cd zyqentra
cp .env.example deploy/.env && chmod 600 deploy/.env   # fill it in
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml logs -f gateway   # wait for "ready"
```

On first start the Gateway container clones Zyora-erp into the `erp-checkout` volume (git reads the
token from the environment; it is not stored), applies `scripts/gateway-config.mjs` and starts OpenClaw.

## 3. Reach it over Tailscale

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:3200      # Zyqentra console for the team
```

Admins reach OpenClaw's own Control UI through an SSH tunnel rather than a proxy (a proxy in front of it
needs `gateway.trustedProxies` set, or local-client checks can be spoofed):

```bash
ssh -L 18789:127.0.0.1:18789 <server>    # then open http://127.0.0.1:18789
```

Do not open ports 3200 or 18789 in the firewall. Run `openclaw-cli security audit` in the gateway
container after any config change; it should report 0 critical findings.

## 4. Team chat (optional)

In the Control UI, enable one channel plugin (Telegram is the quickest), pair it, and restrict it to the
team's accounts. Then schedule the daily report, for example:

```bash
docker compose -f deploy/docker-compose.yml exec gateway openclaw-cli cron add --help
```

## 5. Marketing: publishing, ads and the inbox

Copy `deploy/publishing.env.example` to `deploy/publishing.env` and follow
[MARKETING-SETUP.md](MARKETING-SETUP.md). Those tokens are read by the console only.

Scheduled posts and the inbox work only while the console is running. Customer messages wait in
the hosted receiver's table meanwhile and are picked up at the next start, but a customer who
waits more than 24 hours can no longer be answered through the API.

Do not expose the console to the internet for the webhook: use the receiver in `deploy/supabase/`.

## Auto-deploy on push (Windows PC)

With auto-deploy on, the PC follows GitHub by itself: push to `main` (or merge a pull request),
and a few minutes later the PC is running that version. Nothing has to be opened on GitHub and no
token is needed, because the repository is public.

Turn it on once: double-click `auto-deploy.cmd` in the Zyqentra folder, type `1`, press Enter.
The same file turns it off (`2`), shows what is running (`3`) and updates right now (`4`).

What happens after a push:

1. GitHub runs the `verify` check (CI), about two minutes.
2. Every five minutes a scheduled task on the PC asks GitHub for the newest commit on `main`. If the
   running containers were built from an older commit and `verify` passed for the new one, it
   downloads exactly that commit, adds `deploy\.env` and `deploy\publishing.env` from the Zyqentra
   folder, and runs `docker compose up -d --build`.
3. A Windows notification says which version is now running.

So a push is live roughly 5 to 15 minutes later, depending on how much has to be rebuilt.

Good to know:

- A commit whose `verify` check failed is never deployed. If Docker cannot build a version, the
  previous one keeps running; after three failed tries that version is left alone until the next push.
- It only works while the PC is on, you are signed in to Windows and Docker Desktop is running. It
  catches up at the next check after that.
- It builds from its own clean copy of the code in `%LOCALAPPDATA%\Zyqentra\auto-deploy`, not from
  the Zyqentra folder, so half-finished local edits never reach the running app. The Zyqentra folder
  is not touched: pull in GitHub Desktop when you want the files there up to date.
- While it is on, GitHub decides what runs. A hand build with `zyqentra-docker.cmd` is replaced by
  the newest `main` at the next check. To run local files for a while, turn auto-deploy off first.
- After editing `deploy\.env` or `deploy\publishing.env`, choose `4` (Update now) to apply it.
- The log is `%LOCALAPPDATA%\Zyqentra\auto-deploy\auto-deploy.log`; option `3` shows its last lines.
- After changing `scripts/auto-deploy.ps1` itself, turn auto-deploy on again (`1`): the scheduled
  task runs a copy taken at that moment, so new code from GitHub never changes what runs outside Docker.

How it knows what is running: `deploy/docker-compose.yml` labels both containers with
`zyqentra.commit` (the commit they were built from, or `local` for a hand build).

On an always-on Linux server the same idea is a five-minute cron job or systemd timer around
`git pull && docker compose -f deploy/docker-compose.yml up -d --build`. A GitHub Actions
self-hosted runner is not used on purpose: GitHub advises against them on public repositories,
because a pull request from a stranger could then run code on the machine.

## Upgrades

1. Bump the version in `package.json` (`openclaw`), `apps/console/package.json` (`@openclaw/*`) and
   `deploy/gateway.Dockerfile` (`OPENCLAW_VERSION`) together, and update `package-lock.json` with `npm install`.
2. Read the OpenClaw changelog for plugin API and Workboard changes. Run `npm run verify`.
3. On the server: `git pull && docker compose -f deploy/docker-compose.yml up -d --build`.

## Backups

The `content` volume holds posts, media, ad proposals, customer conversations and leads: back it up
too, and treat it as customer data.
The `openclaw-state` volume holds cards, sessions and agent memory. Back it up daily, for example with
`openclaw backup` inside the container or a volume snapshot, and copy it off the server.
The `erp-checkout` volume can always be re-cloned.
