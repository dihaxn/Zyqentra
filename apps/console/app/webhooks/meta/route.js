import { contentDir } from '../../../lib/content.mjs';
import { ingest, inboxSettings, parseWebhook, verifySignature } from '../../../lib/inbox.mjs';

export const dynamic = 'force-dynamic';

const MAX_BODY = 1024 * 1024;

/**
 * Meta's webhook for Messenger, Instagram and WhatsApp messages. This is the only route that
 * works without a console session, so it trusts nothing but Meta's signature: a body that is
 * not signed with the app secret is refused before it is parsed.
 *
 * GET is Meta's one-time check when you save the webhook URL in the app dashboard.
 */
export async function GET(request) {
  const { verifyToken } = inboxSettings();
  const params = new URL(request.url).searchParams;
  if (verifyToken && params.get('hub.mode') === 'subscribe' && params.get('hub.verify_token') === verifyToken) {
    return new Response(params.get('hub.challenge') ?? '', { headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(request) {
  const { appSecret } = inboxSettings();
  if (!appSecret) return new Response('Webhook is not configured.', { status: 503 });
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return new Response('Too large.', { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return new Response('Too large.', { status: 413 });
  if (!verifySignature(raw, request.headers.get('x-hub-signature-256'), appSecret)) return new Response('Bad signature.', { status: 401 });
  try {
    ingest(contentDir(), parseWebhook(JSON.parse(raw)));
  } catch {
    // Signed but unreadable: acknowledge anyway so Meta does not retry it for hours.
  }
  return new Response('EVENT_RECEIVED', { headers: { 'Content-Type': 'text/plain' } });
}
