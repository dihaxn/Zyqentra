// Public receiver for Meta's message webhooks (Messenger, Instagram, WhatsApp).
//
// The console stays private on your machine or tailnet, so Meta cannot call it. This small
// Supabase Edge Function is the only public piece: it checks Meta's signature, stores the raw
// event in a locked table, and answers at once. The console's background pass fetches the
// stored events every 30 seconds and deletes them (lib/inbox-run.mjs, pullStoredEvents).
//
// Lead questions (optional): when the settings also hold a WhatsApp access token, new chats on the
// ZyoraERP number get the lead questions in lead-flow.ts straight from here, around the clock, and
// the answers go to the locked whatsapp_leads table. While a chat is in those questions its
// messages are not handed to the console. Without the token it only stores events, as before.
//
// Settings come from the function's secrets (META_APP_SECRET, META_WEBHOOK_VERIFY_TOKEN,
// WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN) or, when
// those are not set, from the locked meta_webhook_settings table that whatsapp-inbox.cmd fills.
//
// Deploy (see docs/MARKETING-SETUP.md):
//   supabase functions deploy meta-webhook --no-verify-jwt
import { firstTurn, leadSource, nextTurn, readIncoming, toPayload, type Lead, type Turn } from "./lead-flow.ts";

const TABLE = Deno.env.get("ZYQENTRA_INBOX_EVENTS_TABLE") ?? "meta_webhook_events";
const SETTINGS_TABLE = "meta_webhook_settings";
const SETTINGS_TTL_MS = 60_000;
const MAX_BODY = 1024 * 1024;
const OBJECTS = new Set(["page", "instagram", "whatsapp_business_account"]);
const LEADS_TABLE = "whatsapp_leads";
const GRAPH_VERSION = /^v\d+\.\d+$/.test(Deno.env.get("META_GRAPH_VERSION") ?? "") ? Deno.env.get("META_GRAPH_VERSION") : "v25.0";

type Settings = {
  appSecret: string | null;
  verifyToken: string | null;
  whatsappPhoneNumberId: string | null;
  whatsappAccessToken: string | null;
};

const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

function serviceKey(): string | null {
  // New projects: SUPABASE_SECRET_KEYS = {"default":"sb_secret_..."}. Older ones: the service_role JWT.
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (typeof keys?.default === "string" && keys.default) return keys.default;
  } catch {
    // fall through to the legacy key
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? null;
}

function restHeaders(key: string): Record<string, string> {
  // sb_secret_ keys are not JWTs: send them on apikey only.
  return key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

let cached: { at: number; settings: Settings } | null = null;

async function loadSettings(supabaseUrl: string | undefined, key: string | null): Promise<Settings> {
  const fromEnv: Settings = {
    appSecret: Deno.env.get("META_APP_SECRET") || null,
    verifyToken: Deno.env.get("META_WEBHOOK_VERIFY_TOKEN") || null,
    whatsappPhoneNumberId: Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || null,
    whatsappAccessToken: Deno.env.get("WHATSAPP_ACCESS_TOKEN") || null,
  };
  if ((fromEnv.appSecret && fromEnv.verifyToken) || !supabaseUrl || !key) return fromEnv;
  if (cached && Date.now() - cached.at < SETTINGS_TTL_MS) return cached.settings;

  let row: Record<string, unknown> = {};
  try {
    const response = await fetch(
      `${supabaseUrl}/rest/v1/${SETTINGS_TABLE}?select=*&id=eq.1`,
      { headers: restHeaders(key) },
    );
    if (response.ok) row = (await response.json())?.[0] ?? {};
  } catch {
    // treated as not configured
  }
  const settings: Settings = {
    appSecret: fromEnv.appSecret ?? (typeof row.app_secret === "string" && row.app_secret ? row.app_secret : null),
    verifyToken: fromEnv.verifyToken ?? (typeof row.verify_token === "string" && row.verify_token ? row.verify_token : null),
    whatsappPhoneNumberId: fromEnv.whatsappPhoneNumberId ??
      (typeof row.whatsapp_phone_number_id === "string" && row.whatsapp_phone_number_id ? row.whatsapp_phone_number_id : null),
    whatsappAccessToken: fromEnv.whatsappAccessToken ??
      (typeof row.whatsapp_access_token === "string" && row.whatsapp_access_token ? row.whatsapp_access_token : null),
  };
  // Cache only a working setup, so whatsapp-inbox.cmd sees new settings at once.
  cached = settings.appSecret && settings.verifyToken ? { at: Date.now(), settings } : null;
  return settings;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

async function signedByMeta(raw: string, header: string | null, secret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(raw)));
  const expected = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return sameBytes(encoder.encode(expected), encoder.encode(header.slice(7)));
}

// Keep only WhatsApp changes for our own number, so another number on the same Meta app (or a
// misrouted webhook) never reaches the Inbox agent. Changes without a number id are kept.
// deno-lint-ignore no-explicit-any
function onlyOurNumber(body: any, phoneNumberId: string): boolean {
  if (body.object !== "whatsapp_business_account" || !Array.isArray(body.entry)) return true;
  for (const entry of body.entry) {
    if (!Array.isArray(entry?.changes)) continue;
    entry.changes = entry.changes.filter((change: { value?: { metadata?: { phone_number_id?: unknown } } }) => {
      const id = change?.value?.metadata?.phone_number_id;
      return id === undefined || String(id) === phoneNumberId;
    });
  }
  body.entry = body.entry.filter((entry: { changes?: unknown[] }) => !Array.isArray(entry?.changes) || entry.changes.length > 0);
  return body.entry.length > 0;
}


// ---- Lead questions -------------------------------------------------------------------------

type Rest = { url: string; key: string };

async function restJson(rest: Rest, path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${rest.url}/rest/v1/${path}`, {
    ...init,
    headers: { ...restHeaders(rest.key), "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!response.ok) throw new Error(`Supabase ${response.status}`);
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

async function sendAll(settings: Settings, to: string, turn: Turn): Promise<void> {
  for (const message of turn.send) {
    const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${settings.whatsappPhoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.whatsappAccessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(toPayload(to, message)),
    });
    if (!response.ok) throw new Error(`WhatsApp send ${response.status}`);
  }
}

/** Runs the lead questions for one customer message. True when the bot answered it. */
// deno-lint-ignore no-explicit-any
async function answerLead(rest: Rest, settings: Settings, msg: any, contacts: any[]): Promise<boolean> {
  const from = typeof msg?.from === "string" ? msg.from : null;
  if (!from || ["reaction", "system", "unsupported", "request_welcome"].includes(msg?.type)) return false;
  const incoming = readIncoming(msg);
  const now = new Date().toISOString();
  const found = (await restJson(rest, `${LEADS_TABLE}?wa_id=eq.${encodeURIComponent(from)}&select=*`)) as Lead[];
  const lead = found?.[0];

  if (!lead) {
    const turn = firstTurn(incoming);
    const profile = contacts.find((c) => c?.wa_id === from)?.profile?.name ?? null;
    const created = (await restJson(rest, `${LEADS_TABLE}?on_conflict=wa_id`, {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({
        wa_id: from,
        profile_name: typeof profile === "string" ? profile.slice(0, 80) : null,
        source: leadSource(incoming.text, Boolean(msg.referral)),
        ad_id: msg.referral?.source_id ? String(msg.referral.source_id) : null,
        ctwa_clid: msg.referral?.ctwa_clid ? String(msg.referral.ctwa_clid) : null,
        ...turn.patch,
        first_message_at: now,
        last_message_at: now,
      }),
    })) as Lead[];
    if (!created?.length) return true; // another delivery of the same burst already started the flow
    try {
      await sendAll(settings, from, turn);
    } catch (error) {
      await restJson(rest, `${LEADS_TABLE}?wa_id=eq.${encodeURIComponent(from)}`, {
        method: "PATCH",
        body: JSON.stringify({ step: "human", status: "needs_human", updated_at: now }),
      });
      throw error;
    }
    return true;
  }

  const turn = nextTurn(lead, incoming);
  if (turn.send.length) await sendAll(settings, from, turn); // a failed send leaves the lead where it was
  await restJson(rest, `${LEADS_TABLE}?wa_id=eq.${encodeURIComponent(from)}`, {
    method: "PATCH",
    body: JSON.stringify({ ...turn.patch, last_message_at: now, updated_at: now }),
  });
  return turn.handled;
}

/** The owner replied from the WhatsApp Business app: the bot stops on that chat. */
async function ownerReplied(rest: Rest, to: string): Promise<void> {
  const now = new Date().toISOString();
  await restJson(rest, `${LEADS_TABLE}?wa_id=eq.${encodeURIComponent(to)}&step=not.in.(done,human)`, {
    method: "PATCH",
    body: JSON.stringify({ step: "human", updated_at: now }),
  });
}

/** Answers what the lead questions can, and removes those messages from what the console gets. */
// deno-lint-ignore no-explicit-any
async function runLeadQuestions(body: any, rest: Rest, settings: Settings): Promise<void> {
  const answered = new WeakSet<object>(); // changes whose every message the bot answered
  for (const entry of body.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value ?? {};
      if (change?.field === "smb_message_echoes") {
        for (const echo of value.message_echoes ?? []) {
          if (typeof echo?.to === "string") await ownerReplied(rest, echo.to).catch(() => {});
        }
        continue;
      }
      if (change?.field !== "messages" || !Array.isArray(value.messages)) continue;
      const kept = [];
      for (const msg of value.messages) {
        let handled = false;
        try {
          handled = await answerLead(rest, settings, msg, Array.isArray(value.contacts) ? value.contacts : []);
        } catch (error) {
          console.error(`lead questions skipped: ${error instanceof Error ? error.message : error}`);
          handled = false; // anything unexpected: the Inbox agent gets the message as before
        }
        if (!handled) kept.push(msg);
      }
      value.messages = kept;
      if (kept.length === 0 && !(Array.isArray(value.statuses) && value.statuses.length)) answered.add(change);
    }
    entry.changes = (entry?.changes ?? []).filter((change: object) => !answered.has(change));
  }
  body.entry = (body.entry ?? []).filter((entry: { changes?: unknown[] }) => Array.isArray(entry?.changes) && entry.changes.length > 0);
}

Deno.serve(async (request) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  const settings = await loadSettings(supabaseUrl, key);

  if (request.method === "GET") {
    const params = new URL(request.url).searchParams;
    // A plain visit says whether the receiver is set up, and nothing more.
    if (!params.has("hub.mode")) return text(settings.appSecret && settings.verifyToken && key ? "ready" : "not configured");
    // Meta's one-time check when a callback URL is saved.
    const ok = settings.verifyToken && params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === settings.verifyToken;
    return ok ? text(params.get("hub.challenge") ?? "") : text("Forbidden", 403);
  }
  if (request.method !== "POST") return text("Method not allowed", 405);
  if (!settings.appSecret || !supabaseUrl || !key) return text("Webhook is not configured.", 503);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return text("Too large.", 413);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return text("Too large.", 413);
  if (!(await signedByMeta(raw, request.headers.get("x-hub-signature-256"), settings.appSecret))) return text("Bad signature.", 401);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return text("EVENT_RECEIVED"); // signed but unreadable: do not make Meta retry it for hours
  }
  if (typeof body?.object !== "string" || !OBJECTS.has(body.object)) return text("EVENT_RECEIVED");
  if (settings.whatsappPhoneNumberId && !onlyOurNumber(body, settings.whatsappPhoneNumberId)) return text("EVENT_RECEIVED");
  // Lead questions need our own number id, so they never answer for another number on the app.
  if (body.object === "whatsapp_business_account" && settings.whatsappAccessToken && settings.whatsappPhoneNumberId) {
    await runLeadQuestions(body, { url: supabaseUrl, key }, settings);
    if (body.entry.length === 0) return text("EVENT_RECEIVED");
  }

  const stored = await fetch(`${supabaseUrl}/rest/v1/${encodeURIComponent(TABLE)}`, {
    method: "POST",
    headers: { ...restHeaders(key), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ body }),
  });
  // A 5xx makes Meta deliver the event again later, so nothing is lost if the table is briefly unavailable.
  return stored.ok ? text("EVENT_RECEIVED") : text("Could not store the event.", 500);
});
