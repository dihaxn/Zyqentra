// Public receiver for Meta's message webhooks (Messenger, Instagram, WhatsApp).
//
// The console stays private on your machine or tailnet, so Meta cannot call it. This small
// Supabase Edge Function is the only public piece: it checks Meta's signature, stores the raw
// event in a locked table, and answers at once. The console's background pass fetches the
// stored events every 30 seconds and deletes them (lib/inbox-run.mjs, pullStoredEvents).
//
// It can do nothing else: it holds no messaging token and cannot send, read or list anything.
//
// Deploy (see docs/MARKETING-SETUP.md):
//   supabase functions deploy meta-webhook --no-verify-jwt
//   supabase secrets set META_APP_SECRET=... META_WEBHOOK_VERIFY_TOKEN=...
const TABLE = Deno.env.get("ZYQENTRA_INBOX_EVENTS_TABLE") ?? "meta_webhook_events";
const MAX_BODY = 1024 * 1024;
const OBJECTS = new Set(["page", "instagram", "whatsapp_business_account"]);

const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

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

Deno.serve(async (request) => {
  const secret = Deno.env.get("META_APP_SECRET");
  const verifyToken = Deno.env.get("META_WEBHOOK_VERIFY_TOKEN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  // Meta's one-time check when you save the callback URL in the app dashboard.
  if (request.method === "GET") {
    const params = new URL(request.url).searchParams;
    const ok = verifyToken && params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === verifyToken;
    return ok ? text(params.get("hub.challenge") ?? "") : text("Forbidden", 403);
  }
  if (request.method !== "POST") return text("Method not allowed", 405);
  if (!secret || !supabaseUrl || !serviceKey) return text("Webhook is not configured.", 503);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return text("Too large.", 413);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return text("Too large.", 413);
  if (!(await signedByMeta(raw, request.headers.get("x-hub-signature-256"), secret))) return text("Bad signature.", 401);

  let body: { object?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return text("EVENT_RECEIVED"); // signed but unreadable: do not make Meta retry it for hours
  }
  if (typeof body?.object !== "string" || !OBJECTS.has(body.object)) return text("EVENT_RECEIVED");

  const stored = await fetch(`${supabaseUrl}/rest/v1/${encodeURIComponent(TABLE)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ body }),
  });
  // A 5xx makes Meta deliver the event again later, so nothing is lost if the table is briefly unavailable.
  return stored.ok ? text("EVENT_RECEIVED") : text("Could not store the event.", 500);
});
