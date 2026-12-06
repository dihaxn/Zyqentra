// What happens to conversations: sending a reply the owner approved, and the background pass
// that fetches new messages, wakes the Inbox agent and (in assisted mode) sends safe drafts.
// Kept free of Next.js so it is tested directly.
import { closeSync, mkdirSync, openSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { autoSendProblem, ingest, listThreads, parseWebhook, readDraft, readState, readThread, recordSent, replyProblem, writeState } from './inbox.mjs';

const message = (error) => (error instanceof Error ? error.message : String(error));

/** One send per conversation at a time, so a double click cannot send twice. */
function claimThread(dir, id, now) {
  const folder = path.join(dir, 'inbox', 'locks');
  mkdirSync(folder, { recursive: true });
  const lock = path.join(folder, `${id}.lock`);
  let handle;
  try {
    handle = openSync(lock, 'wx');
  } catch {
    let stale = false;
    try {
      stale = now - statSync(lock).mtimeMs > 2 * 60_000;
    } catch {
      stale = true;
    }
    if (!stale) throw new Error('A reply to this conversation is already being sent.');
    rmSync(lock, { force: true });
    handle = openSync(lock, 'wx');
  }
  closeSync(handle);
  return () => rmSync(lock, { force: true });
}

/** Send a reply to the customer's latest message. `by` is "human" or "assistant". */
export async function sendReply({ dir, id, text, sender, by = 'human', expectReplyTo, now = Date.now }) {
  let release;
  try {
    release = claimThread(dir, id, now());
    const thread = readThread(dir, id);
    const body = String(text ?? '').trim();
    const last = thread.messages[thread.messages.length - 1];
    // The assistant only ever answers a waiting customer. A person may also follow up.
    const answered = !last || last.dir === 'out' || thread.handledId === thread.lastInboundId;
    if (answered && by !== 'human') return { ok: false, message: 'This conversation was already answered.' };
    if (thread.messages.length === 0 || !thread.lastInboundId) return { ok: false, message: 'The customer has not written yet.' };
    if (expectReplyTo && expectReplyTo !== thread.lastInboundId) return { ok: false, message: 'The customer wrote again. Read the new message first.' };
    const problem = replyProblem(thread, body, now());
    if (problem) return { ok: false, message: problem };
    const messageId = await sender.send(thread, body);
    recordSent(dir, id, { text: body, by, messageId: messageId ?? undefined, at: now() });
    return { ok: true, message: 'Sent.' };
  } catch (error) {
    return { ok: false, message: message(error) };
  } finally {
    release?.();
  }
}

/** Fetch webhook bodies a hosted receiver stored for us, oldest first, and delete what we took. */
export async function pullStoredEvents({ events, fetchImpl = fetch }) {
  const none = { parsed: [], done: async () => undefined };
  if (!events) return none;
  const base = `${events.url}/rest/v1/${encodeURIComponent(events.table)}`;
  const headers = { Authorization: `Bearer ${events.key}`, apikey: events.key };
  const response = await fetchImpl(`${base}?select=id,body&order=id.asc&limit=100`, { headers });
  if (!response.ok) throw new Error(`Could not read stored messages (HTTP ${response.status}).`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length === 0) return none;
  const ids = rows.map((row) => Number(row.id)).filter(Number.isSafeInteger);
  const parsed = [];
  for (const row of rows) {
    try {
      parsed.push(...parseWebhook(typeof row.body === 'string' ? JSON.parse(row.body) : row.body));
    } catch {
      // An unreadable row is dropped with the rest, so it cannot block the queue.
    }
  }
  return {
    parsed,
    done: async () => {
      if (ids.length === 0) return;
      const removed = await fetchImpl(`${base}?id=in.(${ids.join(',')})`, { method: 'DELETE', headers });
      if (!removed.ok) throw new Error(`Could not clear stored messages (HTTP ${removed.status}).`);
    },
  };
}

export const NOTIFY_DELAY_MS = 20_000; // let a customer finish typing a burst of messages
export const NOTIFY_RETRY_MS = 10 * 60_000;
export const NOTIFY_MAX_TRIES = 3;

/**
 * One background pass. Never throws; returns what it did.
 *   notifyAgent(thread)  asks the Inbox agent to draft (the console's Gateway chat.send)
 *   sender               createSender(...), used only in assisted mode
 */
export async function processInbox({ dir, settings, sender, notifyAgent, fetchImpl = fetch, now = Date.now }) {
  const report = { received: 0, notified: 0, sent: 0, errors: [] };

  if (settings.events) {
    try {
      const pulled = await pullStoredEvents({ events: settings.events, fetchImpl });
      report.received = ingest(dir, pulled.parsed, now()).length;
      // Delete only after the messages are safely on disk.
      await pulled.done();
    } catch (error) {
      report.errors.push(message(error));
    }
  }

  const state = readState(dir);
  let stateChanged = false;
  for (const thread of listThreads(dir)) {
    if (thread.state === 'needs_draft' && notifyAgent) {
      const seen = state.notified[thread.id];
      const tries = seen?.id === thread.lastInboundId ? seen.tries : 0;
      const due = tries === 0 ? now() - thread.lastInboundAt >= NOTIFY_DELAY_MS : tries < NOTIFY_MAX_TRIES && now() - seen.at >= NOTIFY_RETRY_MS;
      if (due) {
        try {
          await notifyAgent(thread);
          report.notified += 1;
        } catch (error) {
          report.errors.push(`Inbox agent: ${message(error)}`);
        }
        state.notified[thread.id] = { id: thread.lastInboundId, at: now(), tries: tries + 1 };
        stateChanged = true;
      }
    }
    if (thread.state === 'drafted' && settings.mode === 'assisted' && sender) {
      const draft = readDraft(dir, thread.id);
      // One automatic attempt per customer message: if it fails, the draft waits for a person.
      const tried = state.autoTried?.[thread.id] === draft?.replyTo;
      if (!tried && autoSendProblem(thread, draft, { now: now(), linkHosts: settings.linkHosts }) === null) {
        state.autoTried = { ...state.autoTried, [thread.id]: draft.replyTo };
        stateChanged = true;
        const result = await sendReply({ dir, id: thread.id, text: draft.text, sender, by: 'assistant', expectReplyTo: draft.replyTo, now });
        if (result.ok) report.sent += 1;
        else report.errors.push(`${thread.id}: ${result.message}`);
      }
    }
  }
  if (stateChanged) {
    // Forget conversations that no longer exist or moved on, so the file stays small.
    const ids = new Set(listThreads(dir).map((thread) => thread.id));
    for (const id of Object.keys(state.notified)) if (!ids.has(id)) delete state.notified[id];
    for (const id of Object.keys(state.autoTried ?? {})) if (!ids.has(id)) delete state.autoTried[id];
    writeState(dir, state);
  }
  return report;
}
