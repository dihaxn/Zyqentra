// The console's background pass. It does three kinds of housekeeping, none of which decides
// anything a human has not already decided:
//   inbox  fetch new customer messages, ask the Inbox agent for a draft, and in assisted mode
//          send drafts that pass the safety checks
//   posts  publish posts the owner approved for a later time
//   ads    save fresh results, mark campaigns past their end date as ended
//   work   start the agents' assigned Workboard cards (work-run.mjs; ZYQENTRA_AUTO_WORK=off stops it)
// Started once per server process from instrumentation.js. Set ZYQENTRA_WORKER=off to disable.
import { randomUUID } from 'node:crypto';
import { adLimits, writeLimits } from './ads.mjs';
import { adsSettings, createAdsApi } from './ads-api.mjs';
import { refreshCampaigns } from './ads-run.mjs';
import { contentDir } from './content.mjs';
import { CHANNEL_LABELS, createSender, inboxSettings } from './inbox.mjs';
import { processInbox } from './inbox-run.mjs';
import { publishDuePosts } from './publish-run.mjs';
import { autoWorkEnabled, startTeamWork } from './work-run.mjs';

export const TICK_MS = 30_000;
const ADS_EVERY_MS = 30 * 60_000;
const WORK_EVERY_MS = 2 * 60_000;

/** Ask the Inbox agent to draft a reply. Customer text is never put in this message. */
export function inboxNotifier(callGateway) {
  return async (thread) => {
    const message =
      `New customer message on ${CHANNEL_LABELS[thread.channel]}. Conversation id: ${thread.id}. ` +
      'Read it with zyqentra_inbox_read, save any order details with zyqentra_inbox_save_lead, ' +
      'then draft the reply with zyqentra_inbox_draft_reply.';
    const send = (sessionKey) => callGateway('chat.send', { sessionKey, agentId: 'inbox', message, idempotencyKey: randomUUID() });
    try {
      // One session per conversation, so one customer's chat never colours another's reply.
      await send(`agent:inbox:${thread.id}`);
    } catch (error) {
      if (!/session/i.test(error instanceof Error ? error.message : '')) throw error;
      await send('agent:inbox:main');
    }
  };
}

export function createWorker({ env = process.env, callGateway, fetchImpl = fetch, toJpeg, now = Date.now, log = console } = {}) {
  let running = false;
  let lastAds = 0;
  let lastWork = 0;

  async function tick() {
    if (running) return null;
    running = true;
    const report = {};
    try {
      const dir = contentDir();
      const settings = inboxSettings(env);
      report.inbox = await processInbox({
        dir,
        settings,
        sender: settings.mode === 'assisted' ? createSender({ settings, fetchImpl }) : null,
        notifyAgent: callGateway ? inboxNotifier(callGateway) : null,
        fetchImpl,
        now,
      });
      report.posts = await publishDuePosts({ dir, env, fetchImpl, toJpeg, now });
      if (now() - lastAds >= ADS_EVERY_MS) {
        lastAds = now();
        try {
          writeLimits(dir, adLimits(env));
        } catch (error) {
          log.error(`[zyqentra worker] ad caps: ${error instanceof Error ? error.message : error}`);
        }
        const ads = adsSettings(env);
        report.ads = await refreshCampaigns({ dir, api: ads ? createAdsApi({ settings: ads, fetchImpl, toJpeg }) : null, now });
      }
      if (callGateway && autoWorkEnabled(env) && now() - lastWork >= WORK_EVERY_MS) {
        lastWork = now();
        try {
          report.work = await startTeamWork({ callGateway });
          if (report.work.started.length > 0) log.info?.(`[zyqentra worker] started: ${report.work.started.join('; ')}`);
        } catch (error) {
          log.error(`[zyqentra worker] cards: ${error instanceof Error ? error.message : error}`);
        }
      }
      for (const problem of [...(report.inbox?.errors ?? []), ...(report.posts?.errors ?? []), ...(report.work?.errors ?? [])]) {
        log.error(`[zyqentra worker] ${problem}`);
      }
    } catch (error) {
      log.error(`[zyqentra worker] ${error instanceof Error ? error.message : error}`);
    } finally {
      running = false;
    }
    return report;
  }

  return { tick };
}

export function startWorker(options) {
  const cache = globalThis;
  if (cache.__zyqentraWorker) return;
  const worker = createWorker(options);
  const timer = setInterval(() => void worker.tick(), TICK_MS);
  timer.unref?.();
  cache.__zyqentraWorker = { worker, timer };
  setTimeout(() => void worker.tick(), 5_000).unref?.();
}
