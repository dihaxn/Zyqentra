// Customer conversations from Messenger, Instagram and WhatsApp.
//
//   <dir>/inbox/threads/<id>.json   the conversation. Written only by the console (here).
//   <dir>/inbox/drafts/<id>.json    the Inbox agent's draft reply. Written only by the plugin.
//   <dir>/inbox/leads/<id>.json     order details the agent collected. Written only by the plugin.
//   <dir>/inbox/state.json          which messages the agent was told about. Console only.
//
// The messaging tokens live in the console's environment. Agents never send: a reply goes out
// when a signed-in human sends it, or in assisted mode when a draft passes autoSendProblem().
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const CHANNELS = ['messenger', 'instagram', 'whatsapp'];
export const CHANNEL_LABELS = { messenger: 'Messenger', instagram: 'Instagram', whatsapp: 'WhatsApp' };
export const THREAD_ID = /^(messenger|instagram|whatsapp)-[0-9a-f]{16}$/;
export const WINDOW_MS = 24 * 3_600_000;
export const REPLY_LIMITS = { messenger: 2000, instagram: 1000, whatsapp: 4096 };
const MAX_MESSAGES = 300;
const MAX_TEXT = 4096;

const GRAPH = 'https://graph.facebook.com';

function writeAtomic(file, data) {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const inboxDir = (dir, name) => path.join(dir, 'inbox', name);

/** Stable, opaque id for a conversation: the customer's platform id never appears in a URL. */
export function threadIdFor(channel, address) {
  if (!CHANNELS.includes(channel)) throw new Error('Unknown channel.');
  return `${channel}-${createHash('sha256').update(`${channel}:${address}`).digest('hex').slice(0, 16)}`;
}

/** Meta signs every webhook body with the app secret (X-Hub-Signature-256). */
export function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(rawBody).digest('hex'));
  const given = Buffer.from(header.slice(7));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const clip = (text) => String(text ?? '').slice(0, MAX_TEXT);
const ATTACHMENT = { image: 'a photo', video: 'a video', audio: 'a voice message', file: 'a file', document: 'a file', sticker: 'a sticker', location: 'a location', contacts: 'a contact', share: 'a link', story_mention: 'a story mention', reel: 'a reel', ig_reel: 'a reel' };
const attachmentNote = (type) => `[sent ${ATTACHMENT[type] ?? 'an attachment'}]`;

function pageMessages(entry, channel) {
  const events = [];
  for (const item of entry.messaging ?? []) {
    const sender = String(item.sender?.id ?? '');
    const recipient = String(item.recipient?.id ?? '');
    const at = Number(item.timestamp) || Date.now();
    if (item.message) {
      const echo = Boolean(item.message.is_echo) || sender === String(entry.id);
      const parts = [];
      if (typeof item.message.text === 'string' && item.message.text.trim() !== '') parts.push(item.message.text);
      for (const attachment of item.message.attachments ?? []) parts.push(attachmentNote(attachment?.type));
      const address = echo ? recipient : sender;
      if (parts.length === 0 || !address || !item.message.mid) continue;
      events.push({ channel, address, id: String(item.message.mid), dir: echo ? 'out' : 'in', text: clip(parts.join('\n')), at });
    } else if (item.postback && sender) {
      // "Get started" and menu buttons arrive as postbacks.
      const title = item.postback.title ?? 'Get started';
      events.push({ channel, address: sender, id: `postback-${sender}-${at}`, dir: 'in', text: clip(`[tapped "${title}"]`), at });
    }
  }
  return events;
}

function whatsappText(message) {
  switch (message.type) {
    case 'text':
      return message.text?.body;
    case 'button':
      return message.button?.text;
    case 'interactive':
      return message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title;
    case 'image':
    case 'video':
    case 'document':
    case 'audio':
    case 'sticker':
    case 'location':
    case 'contacts': {
      const caption = message[message.type]?.caption;
      return caption ? `${attachmentNote(message.type)}\n${caption}` : attachmentNote(message.type);
    }
    default:
      return attachmentNote(message.type);
  }
}

function whatsappMessages(entry) {
  const events = [];
  for (const change of entry.changes ?? []) {
    const value = change.value ?? {};
    const names = new Map((value.contacts ?? []).map((contact) => [String(contact.wa_id), contact.profile?.name]));
    if (change.field === 'messages') {
      for (const message of value.messages ?? []) {
        const address = String(message.from ?? '').replace(/\D/g, '');
        const text = whatsappText(message);
        if (!address || !message.id || !text) continue;
        events.push({ channel: 'whatsapp', address, id: String(message.id), dir: 'in', text: clip(text), at: (Number(message.timestamp) || 0) * 1000 || Date.now(), name: names.get(address) });
      }
    } else if (change.field === 'smb_message_echoes') {
      // Replies typed in the WhatsApp Business app on the phone (coexistence).
      for (const message of value.message_echoes ?? []) {
        const address = String(message.to ?? '').replace(/\D/g, '');
        const text = whatsappText(message);
        if (!address || !message.id || !text) continue;
        events.push({ channel: 'whatsapp', address, id: String(message.id), dir: 'out', text: clip(text), at: (Number(message.timestamp) || 0) * 1000 || Date.now() });
      }
    }
  }
  return events;
}

/** Turn one webhook body into plain message events. Unknown shapes produce nothing. */
export function parseWebhook(payload) {
  const events = [];
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    if (payload.object === 'page') events.push(...pageMessages(entry, 'messenger'));
    else if (payload.object === 'instagram') events.push(...pageMessages(entry, 'instagram'));
    else if (payload.object === 'whatsapp_business_account') events.push(...whatsappMessages(entry));
  }
  return events;
}

export function readThread(dir, id) {
  if (!THREAD_ID.test(id)) throw new Error('Unknown conversation.');
  const thread = readJson(path.join(inboxDir(dir, 'threads'), `${id}.json`));
  if (thread?.v !== 1 || thread.id !== id) throw new Error('Unknown conversation.');
  return thread;
}

function writeThread(dir, thread) {
  mkdirSync(inboxDir(dir, 'threads'), { recursive: true });
  writeAtomic(path.join(inboxDir(dir, 'threads'), `${thread.id}.json`), `${JSON.stringify(thread, null, 2)}\n`);
}

/** Add message events to their conversations. Returns the ids that got a new customer message. */
export function ingest(dir, events, now = Date.now()) {
  const touched = new Set();
  const byThread = new Map();
  for (const event of events) {
    const id = threadIdFor(event.channel, event.address);
    byThread.set(id, [...(byThread.get(id) ?? []), event]);
  }
  for (const [id, items] of byThread) {
    let thread;
    try {
      thread = readThread(dir, id);
    } catch {
      thread = { v: 1, id, channel: items[0].channel, customer: { address: items[0].address }, messages: [], lastInboundAt: 0, lastInboundId: '', updatedAt: now };
    }
    const known = new Set(thread.messages.map((message) => message.id));
    let changed = false;
    for (const event of items.sort((a, b) => a.at - b.at)) {
      if (known.has(event.id)) continue;
      known.add(event.id);
      // A reply we sent through the API comes back as an echo: keep ours, skip the copy.
      if (event.dir === 'out' && thread.messages.some((message) => message.dir === 'out' && message.text === event.text && Math.abs(message.at - event.at) < 120_000)) continue;
      thread.messages.push({ id: event.id, dir: event.dir, text: event.text, at: event.at, ...(event.dir === 'out' ? { by: 'business' } : {}) });
      if (event.name && !thread.customer.name) thread.customer.name = String(event.name).slice(0, 100);
      if (event.dir === 'in') {
        thread.lastInboundAt = Math.max(thread.lastInboundAt, event.at);
        thread.lastInboundId = event.id;
        touched.add(id);
      }
      changed = true;
    }
    if (!changed) continue;
    thread.messages.sort((a, b) => a.at - b.at);
    thread.messages = thread.messages.slice(-MAX_MESSAGES);
    thread.updatedAt = now;
    writeThread(dir, thread);
  }
  return [...touched];
}

export function readDraft(dir, id) {
  const draft = THREAD_ID.test(id) ? readJson(path.join(inboxDir(dir, 'drafts'), `${id}.json`)) : null;
  return draft?.v === 1 && draft.threadId === id ? draft : null;
}

export function readLead(dir, id) {
  const lead = THREAD_ID.test(id) ? readJson(path.join(inboxDir(dir, 'leads'), `${id}.json`)) : null;
  return lead?.v === 1 ? lead : null;
}

/** needs_draft: customer waits, no draft. drafted / handoff: a draft waits for the owner. */
export function threadState(thread, draft) {
  const last = thread.messages[thread.messages.length - 1];
  if (!last || last.dir === 'out' || thread.handledId === thread.lastInboundId) return 'answered';
  if (draft && draft.replyTo === thread.lastInboundId) return draft.handoff ? 'handoff' : 'drafted';
  return 'needs_draft';
}

export function listThreads(dir) {
  let files = [];
  try {
    files = readdirSync(inboxDir(dir, 'threads')).filter((file) => file.endsWith('.json'));
  } catch {
    return [];
  }
  const threads = [];
  for (const file of files) {
    try {
      const thread = readThread(dir, file.slice(0, -5));
      const draft = readDraft(dir, thread.id);
      threads.push({ ...thread, draft: draft && draft.replyTo === thread.lastInboundId ? draft : null, state: threadState(thread, draft), lead: readLead(dir, thread.id) });
    } catch {
      // A half-written or foreign file: skip it.
    }
  }
  return threads.sort((a, b) => Math.max(b.lastInboundAt, b.updatedAt) - Math.max(a.lastInboundAt, a.updatedAt));
}

export function waitingCount(dir) {
  return listThreads(dir).filter((thread) => thread.state !== 'answered').length;
}

/** Record a reply that was sent, so the conversation shows it and the customer stops "waiting". */
export function recordSent(dir, id, { text, by, messageId, at = Date.now() }) {
  const thread = readThread(dir, id);
  thread.messages.push({ id: messageId ?? `sent-${at}-${randomBytes(3).toString('hex')}`, dir: 'out', text, at, by });
  thread.updatedAt = at;
  writeThread(dir, thread);
  return thread;
}

/** The owner answered somewhere else (a call, the phone app) or no reply is needed. */
export function markHandled(dir, id, now = Date.now()) {
  const thread = readThread(dir, id);
  thread.handledId = thread.lastInboundId;
  thread.updatedAt = now;
  writeThread(dir, thread);
  return thread;
}

/** Why a reply cannot be sent now, or null. */
export function replyProblem(thread, text, now = Date.now()) {
  const body = String(text ?? '').trim();
  if (body === '') return 'Write a reply first.';
  const limit = REPLY_LIMITS[thread.channel];
  if (body.length > limit) return `${CHANNEL_LABELS[thread.channel]} replies can be at most ${limit} characters.`;
  if (now - thread.lastInboundAt > WINDOW_MS) {
    return `The customer's last message is more than 24 hours old, so ${CHANNEL_LABELS[thread.channel]} no longer accepts a normal reply. Answer from the ${CHANNEL_LABELS[thread.channel]} app, or wait for the customer to write again.`;
  }
  return null;
}

export const SAFE_INTENTS = new Set(['greeting', 'services', 'hours_contact', 'collect_details']);
const PRICE = /(?:rs\.?|lkr|usd|රු|\$|€|£)\s*\d|\d[\d,.]*\s*(?:rs\b|lkr|rupees|usd|dollars|\/[-=])|\d\s*%/i;
const COMMITMENT = /\b(guarantee|confirmed|refund|discount|free of charge|invoice|bank account|account number|password|otp)\b/i;
export const MAX_AUTO_LENGTH = 600;
export const MAX_AUTO_PER_DAY = 8;

/**
 * Assisted mode: why this draft must wait for a person, or null when it may be sent as is.
 * The agent's own label is not trusted alone: the text is checked for prices, commitments and links.
 */
export function autoSendProblem(thread, draft, { now = Date.now(), linkHosts = [] } = {}) {
  if (!draft || draft.replyTo !== thread.lastInboundId) return 'There is no draft for the latest message.';
  if (draft.handoff) return 'The agent handed this over to a person.';
  if (!SAFE_INTENTS.has(draft.intent)) return `Replies about "${draft.intent}" always wait for a person.`;
  if (draft.text.length > MAX_AUTO_LENGTH) return 'The reply is long.';
  if (PRICE.test(draft.text)) return 'The reply mentions a price or percentage.';
  if (COMMITMENT.test(draft.text)) return 'The reply makes a commitment or mentions payment details.';
  for (const match of draft.text.matchAll(/\bhttps?:\/\/([^\s/]+)|\b((?:[a-z0-9-]+\.)+(?:com|lk|net|org|io|app|me))\b/gi)) {
    const host = (match[1] ?? match[2]).toLowerCase().replace(/^www\./, '');
    if (!linkHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) return `The reply links to ${host}.`;
  }
  const since = now - 86_400_000;
  if (thread.messages.filter((message) => message.dir === 'out' && message.by === 'assistant' && message.at > since).length >= MAX_AUTO_PER_DAY) {
    return 'The assistant already sent several replies today in this conversation.';
  }
  return replyProblem(thread, draft.text, now);
}

export function inboxSettings(env = process.env) {
  const version = /^v\d+\.\d+$/.test(env.META_GRAPH_VERSION ?? '') ? env.META_GRAPH_VERSION : 'v25.0';
  const hosts = String(env.ZYQENTRA_INBOX_LINK_HOSTS ?? 'zyoraerp.com')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return {
    mode: env.ZYQENTRA_INBOX_MODE === 'assisted' ? 'assisted' : 'draft',
    appSecret: env.META_APP_SECRET || null,
    verifyToken: env.META_WEBHOOK_VERIFY_TOKEN || null,
    page: env.META_PAGE_ACCESS_TOKEN && env.META_PAGE_ID ? { token: env.META_PAGE_ACCESS_TOKEN, pageId: env.META_PAGE_ID } : null,
    whatsapp: env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID ? { token: env.WHATSAPP_ACCESS_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID } : null,
    events: env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && env.ZYQENTRA_INBOX_EVENTS_TABLE
      ? { url: env.SUPABASE_URL.replace(/\/+$/, ''), key: env.SUPABASE_SERVICE_ROLE_KEY, table: env.ZYQENTRA_INBOX_EVENTS_TABLE }
      : null,
    linkHosts: hosts,
    version,
  };
}

/** What is missing per channel, for the Inbox page (no secrets). */
export function inboxReadiness(settings) {
  const receive = settings.appSecret && settings.verifyToken ? null : 'Set META_APP_SECRET and META_WEBHOOK_VERIFY_TOKEN so messages can arrive.';
  const page = settings.page ? null : 'Set META_PAGE_ID and META_PAGE_ACCESS_TOKEN (with pages_messaging) to reply.';
  return {
    receive,
    messenger: page,
    instagram: page,
    whatsapp: settings.whatsapp ? null : 'Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID to reply.',
  };
}

function numericId(value, name) {
  if (!/^\d{3,30}$/.test(String(value ?? ''))) throw new Error(`${name} must be set to a numeric id.`);
  return String(value);
}

export function createSender({ settings, fetchImpl = fetch }) {
  async function post(pathName, token, body) {
    const response = await fetchImpl(`${GRAPH}/${settings.version}/${pathName}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.error) throw new Error(`Meta: ${data?.error?.error_user_msg ?? data?.error?.message ?? `HTTP ${response.status}`}`);
    return data;
  }

  return {
    /** Send one text reply inside the customer-service window. Returns the platform's message id. */
    async send(thread, text) {
      if (thread.channel === 'whatsapp') {
        if (!settings.whatsapp) throw new Error('WhatsApp is not connected (WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID).');
        const data = await post(`${numericId(settings.whatsapp.phoneNumberId, 'WHATSAPP_PHONE_NUMBER_ID')}/messages`, settings.whatsapp.token, {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: numericId(thread.customer.address, 'The customer number'),
          type: 'text',
          text: { preview_url: false, body: text },
        });
        return data.messages?.[0]?.id ?? null;
      }
      if (!settings.page) throw new Error('Messenger and Instagram are not connected (META_PAGE_ID, META_PAGE_ACCESS_TOKEN).');
      const data = await post(`${numericId(settings.page.pageId, 'META_PAGE_ID')}/messages`, settings.page.token, {
        recipient: { id: numericId(thread.customer.address, 'The customer id') },
        messaging_type: 'RESPONSE',
        message: { text },
      });
      return data.message_id ?? null;
    },
  };
}

/** Console-only notes about which customer messages the Inbox agent was already told about. */
export function readState(dir) {
  const state = readJson(path.join(dir, 'inbox', 'state.json'));
  return state?.v === 1 && state.notified ? state : { v: 1, notified: {} };
}

export function writeState(dir, state) {
  mkdirSync(path.join(dir, 'inbox'), { recursive: true });
  writeAtomic(path.join(dir, 'inbox', 'state.json'), `${JSON.stringify(state)}\n`);
}
