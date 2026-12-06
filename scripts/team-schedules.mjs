#!/usr/bin/env node
// Register the team's routines with the running Gateway (idempotent: each job has a
// declaration key, so re-running updates instead of duplicating). Waits for the Gateway first.
// Usage: OPENCLAW_GATEWAY_TOKEN=... OPENCLAW_STATE_DIR=... node scripts/team-schedules.mjs
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const TIMEZONE = 'Asia/Colombo';

// Each run lands in the agent's main chat, which the console shows. Edit or pause them in
// OpenClaw's Control UI (Automations) or with `openclaw cron disable <id>`.
export const SCHEDULES = [
  {
    key: 'zyqentra-lead-daily-report',
    agent: 'lead',
    name: 'Daily team report',
    cron: '47 17 * * *',
    message:
      'Daily report. Check the Workboard, the social queue (zyqentra_social_list_posts), ad proposals (zyqentra_ads_list), ' +
      'customer conversations (zyqentra_inbox_list) and new leads (zyqentra_inbox_leads). Make a card for each new lead that has none. ' +
      'Reply with short bullets: done today, in progress, blocked (and what unblocks it), posts waiting for my approval, ' +
      'ad proposals waiting and ad spend committed this month, customers waiting for a reply, new leads, decisions I need to make. ' +
      'Chase any card that has not moved in 2 days with its owner.',
  },
  {
    key: 'zyqentra-strategist-weekly-plan',
    agent: 'strategist',
    name: 'Weekly marketing review and plan',
    cron: '41 8 * * 1',
    message:
      'Weekly marketing review. Read last week\'s results (zyqentra_social_insights for each platform, and rejected posts with ' +
      'their notes). Then write next week\'s content plan as Workboard cards assigned to marketer (one card per post or batch, ' +
      'with platform, format, language, hook, CTA and suggested time) and any paid-ad plan as a card for me. Save lessons to memory.',
  },
  {
    key: 'zyqentra-marketer-content-run',
    agent: 'marketer',
    name: 'Content production run',
    cron: '13 10 * * 1,3,5',
    message:
      'Content run. Take the Workboard cards assigned to you in todo or ready (highest priority first, at most 3). For each: ' +
      'make the visual or video, write the captions, queue it with zyqentra_social_queue_post, move the card to review and ' +
      'comment the post id. Also fix and re-queue any post I rejected. If there is nothing assigned, reply in one line.',
  },
  {
    key: 'zyqentra-ads-review',
    agent: 'ads',
    name: 'Ad results and proposals',
    cron: '23 9 * * 2,5',
    message:
      'Ads review. Read zyqentra_ads_list (caps, what is running, what I rejected and why) and zyqentra_ads_insights for the last 7 days. ' +
      'For a running campaign that performs badly after 2 full days, propose a pause with the numbers. Then look at published posts ' +
      '(zyqentra_social_list_posts, zyqentra_social_insights) and Workboard cards assigned to you: if one clear opportunity fits the ' +
      'remaining budget, propose it (at most 2 new proposals per run). Reply with 3 lines: running, proposed, spend against the cap.',
  },
  {
    key: 'zyqentra-seo-weekly',
    agent: 'seo',
    name: 'Weekly search check',
    cron: '17 8 * * 4',
    message:
      'Weekly search check. Run zyqentra_seo_site_audit on each company site and zyqentra_seo_search_performance for the last 28 days ' +
      '(skip it with one line if Search Console is not connected). Compare with what you saved in memory last week. Create at most 3 ' +
      'Workboard cards for the most valuable fixes or new pages, each with the exact text to use. Reply with: score, what changed, the cards.',
  },
  {
    key: 'zyqentra-dev-triage',
    agent: 'dev',
    name: 'Issue and PR triage',
    cron: '7 9 * * 1-5',
    message:
      'Triage. List new or updated issues and open pull requests on dihaxn/Zyora-erp. Label and plan new issues, review PRs ' +
      'whose checks finished, hand passing PRs to qa through a Workboard card. Reply with a 3-line summary.',
  },
];

/** Errors that only mean the Gateway or the agent is still starting. */
export function isStartupDelay(message) {
  return /not completed startup|still starting|startup inspection|UNAVAILABLE|not ready|ECONNREFUSED|did not answer/i.test(message);
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const bin = process.env.OPENCLAW_BIN ?? path.join(root, 'node_modules', 'openclaw', 'openclaw.mjs');
  const run = (args) =>
    bin.endsWith('.mjs')
      ? execFileSync(process.execPath, [bin, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
      : execFileSync(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });

  return (async () => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        run(['gateway', 'call', 'health']);
        break;
      } catch {
        if (attempt >= 60) {
          console.error('Team schedules: the Gateway did not come up; run `npm run team:schedules` later.');
          process.exit(1);
        }
        await sleep(5000);
      }
    }
    for (const job of SCHEDULES) {
      const args = [
        'cron', 'add',
        '--name', job.name,
        '--agent', job.agent,
        '--cron', job.cron,
        '--tz', TIMEZONE,
        '--session', 'main',
        '--message', job.message,
        '--declaration-key', job.key,
        '--no-deliver',
      ];
      // The Gateway answers before every agent has finished starting: retry until it has.
      for (let attempt = 1; ; attempt += 1) {
        try {
          run(args);
          console.log(`Team schedules: ${job.name} (${job.agent}, ${job.cron} ${TIMEZONE})`);
          break;
        } catch (error) {
          const message = error.stderr?.toString().trim() || error.message;
          if (attempt < 36 && isStartupDelay(message)) {
            await sleep(5000);
            continue;
          }
          console.error(`Team schedules: could not register ${job.key}: ${message}`);
          break;
        }
      }
    }
  })();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
