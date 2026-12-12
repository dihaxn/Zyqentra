// Connects the WhatsApp business number to the Inbox, without printing any secret.
//   node scripts/whatsapp-inbox.mjs                 (or: whatsapp-inbox.cmd)
//   node scripts/whatsapp-inbox.mjs --mode assisted (also switch automatic replies on)
//   node scripts/whatsapp-inbox.mjs --check         (only report, change nothing)
//   node scripts/whatsapp-inbox.mjs --lead-bot      (also let the receiver ask new chats the
//                                                    ZyoraERP lead questions, around the clock)
//   node scripts/whatsapp-inbox.mjs --lead-bot-off  (stop the lead questions)
//
// What it does, in order:
//   1. Takes the Meta app secret from deploy/publishing.env or, if empty there, from the clipboard
//      (copied from Meta app, App settings, Basic), checks it with Meta and saves it.
//   2. Saves the app secret, verify token and WhatsApp number id in the locked Supabase table the
//      meta-webhook receiver reads (meta_webhook_settings), and checks the receiver answers.
//   3. Makes sure the Meta app listens for WhatsApp "messages" (and "smb_message_echoes").
//   4. Subscribes the WhatsApp Business Account to the app, pointing it at the receiver.
//   5. Sets the console's reply mode (--mode).
//   6. With --lead-bot, copies the WhatsApp access token from deploy/publishing.env into the same
//      locked table, so the receiver can send the lead questions; --lead-bot-off removes it.
//      Needs deploy/supabase/whatsapp-leads.sql run once.
// Every step can be run again safely.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv, redact } from './social-check.mjs';

export const META_APP_ID = '766405872748305';
export const WABA_ID = '897301249616882';
export const WANTED_FIELDS = ['messages', 'smb_message_echoes'];
const GRAPH = 'https://graph.facebook.com';

/** Set KEY=value in env file text, replacing the existing line or adding one at the end. */
export function setEnvValue(text, key, value) {
  const lines = String(text).split(/\r?\n/);
  const index = lines.findIndex((line) => new RegExp(`^\\s*${key}\\s*=`).test(line));
  if (index >= 0) lines[index] = `${key}=${value}`;
  else {
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push(`${key}=${value}`, '');
  }
  return lines.join('\n');
}

export const looksLikeAppSecret = (value) => /^[0-9a-f]{32}$/.test(String(value ?? '').trim());

/** The receiver's public address for a Supabase project URL. */
export const receiverUrl = (supabaseUrl) => `${String(supabaseUrl).replace(/\/+$/, '')}/functions/v1/meta-webhook`;

/** Headers for Supabase's REST API: sb_secret_ keys go on apikey only, legacy JWT keys on both. */
export const supabaseHeaders = (key) => (String(key).startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });

/** What the app-level subscription is missing, from GET /{app}/subscriptions data. */
export function subscriptionGap(data, callbackUrl) {
  const current = (Array.isArray(data) ? data : []).find((item) => item?.object === 'whatsapp_business_account');
  const fields = (current?.fields ?? []).map((field) => (typeof field === 'string' ? field : field?.name)).filter(Boolean);
  const missing = WANTED_FIELDS.filter((field) => !fields.includes(field));
  return { exists: Boolean(current), callback: current?.callback_url ?? null, fields, missing, ours: current?.callback_url === callbackUrl };
}

/** 'on', 'off' or null from the command line; both flags together is a mistake. */
export function leadBotChange(args) {
  const on = args.includes('--lead-bot');
  const off = args.includes('--lead-bot-off');
  if (on && off) throw new Error('Use --lead-bot or --lead-bot-off, not both.');
  return on ? 'on' : off ? 'off' : null;
}

/** Extra settings-row fields for the lead questions. Nothing when unchanged, so older tables still work. */
export function leadBotFields(change, accessToken) {
  if (change === 'on') {
    if (!accessToken) throw new Error('WHATSAPP_ACCESS_TOKEN is empty in deploy\\publishing.env.');
    return { whatsapp_access_token: accessToken };
  }
  if (change === 'off') return { whatsapp_access_token: null };
  return {};
}

function readClipboard() {
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const modeIndex = args.indexOf('--mode');
  const mode = modeIndex >= 0 ? args[modeIndex + 1] : null;
  if (mode && !['draft', 'assisted'].includes(mode)) throw new Error('--mode must be draft or assisted.');
  const leadBot = leadBotChange(args);

  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const envPath = join(root, 'deploy', 'publishing.env');
  if (!existsSync(envPath)) throw new Error('deploy\\publishing.env is missing. Run social-setup.cmd first.');
  let envText = readFileSync(envPath, 'utf8');
  const env = parseEnv(envText);
  const secrets = [env.WHATSAPP_ACCESS_TOKEN, env.SUPABASE_SERVICE_ROLE_KEY, env.META_WEBHOOK_VERIFY_TOKEN, env.META_APP_SECRET];
  const say = (line) => console.log(redact(line, secrets));
  const ok = (line) => say(`  OK   ${line}`);
  const todo = (line) => say(`  TODO ${line}`);

  for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'META_WEBHOOK_VERIFY_TOKEN']) {
    if (!env[key]) throw new Error(`${key} is empty in deploy\\publishing.env.`);
  }
  const graph = `${GRAPH}/${/^v\d+\.\d+$/.test(env.META_GRAPH_VERSION ?? '') ? env.META_GRAPH_VERSION : 'v25.0'}`;
  const callbackUrl = receiverUrl(env.SUPABASE_URL);

  // 1. App secret
  say('1. Meta app secret');
  let appSecret = env.META_APP_SECRET?.trim() ?? '';
  let fromClipboard = false;
  if (!appSecret) {
    appSecret = readClipboard();
    fromClipboard = true;
    secrets.push(appSecret);
  }
  if (!looksLikeAppSecret(appSecret)) {
    todo('Copy the App secret first: developers.facebook.com, app "Ceylolabs", App settings, Basic, App secret, Show, then copy it. Run this again.');
    process.exitCode = 1;
    return;
  }
  const appToken = `${META_APP_ID}|${appSecret}`;
  secrets.push(appToken);
  const appCheck = await fetch(`${graph}/${META_APP_ID}?fields=id,name`, { headers: { Authorization: `Bearer ${appToken}` } });
  if (!appCheck.ok) {
    todo(`Meta did not accept that app secret (HTTP ${appCheck.status}). Copy the App secret of the "Ceylolabs" app again and rerun.`);
    process.exitCode = 1;
    return;
  }
  if (fromClipboard && !checkOnly) {
    envText = setEnvValue(envText, 'META_APP_SECRET', appSecret);
    writeFileSync(envPath, envText);
    ok(`saved in deploy\\publishing.env (${appSecret.length} characters). You can clear the clipboard now.`);
  } else ok(`accepted by Meta (${appSecret.length} characters)`);

  // 2. Receiver settings
  say('2. Message receiver');
  const rest = `${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/meta_webhook_settings`;
  if (!checkOnly) {
    const saved = await fetch(`${rest}?on_conflict=id`, {
      method: 'POST',
      headers: { ...supabaseHeaders(env.SUPABASE_SERVICE_ROLE_KEY), 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        id: 1,
        app_secret: appSecret,
        verify_token: env.META_WEBHOOK_VERIFY_TOKEN,
        whatsapp_phone_number_id: env.WHATSAPP_PHONE_NUMBER_ID,
        ...leadBotFields(leadBot, env.WHATSAPP_ACCESS_TOKEN),
        updated_at: new Date().toISOString(),
      }),
    });
    if (!saved.ok) {
      const hint = leadBot ? 'Were meta-webhook-events.sql and whatsapp-leads.sql run?' : 'Was meta-webhook-events.sql run?';
      throw new Error(`Could not save the receiver settings in Supabase (HTTP ${saved.status}). ${hint}`);
    }
    ok('settings saved in Supabase');
  }
  const status = await (await fetch(callbackUrl)).text();
  if (status.trim() !== 'ready') {
    todo(`the receiver says "${status.trim().slice(0, 60)}". It may need the latest deploy/supabase/functions/meta-webhook (or wait a minute and rerun).`);
    process.exitCode = 1;
    return;
  }
  const challenge = `zq${Date.now()}`;
  const verify = new URL(callbackUrl);
  verify.search = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': env.META_WEBHOOK_VERIFY_TOKEN, 'hub.challenge': challenge }).toString();
  if ((await (await fetch(verify)).text()) !== challenge) throw new Error('The receiver did not pass the verify check.');
  ok(`ready at ${callbackUrl}`);

  // 3. App-level webhook fields
  say('3. Meta app webhook');
  const subs = await (await fetch(`${graph}/${META_APP_ID}/subscriptions`, { headers: { Authorization: `Bearer ${appToken}` } })).json();
  const gap = subscriptionGap(subs?.data, callbackUrl);
  if (gap.missing.length === 0 && gap.exists) ok(`listens for ${gap.fields.join(', ')}`);
  else if (checkOnly) todo(`the app does not listen for ${gap.missing.join(', ')} yet`);
  else {
    const body = new URLSearchParams({
      object: 'whatsapp_business_account',
      callback_url: callbackUrl,
      verify_token: env.META_WEBHOOK_VERIFY_TOKEN,
      fields: [...new Set([...gap.fields, ...WANTED_FIELDS])].join(','),
    });
    const set = await fetch(`${graph}/${META_APP_ID}/subscriptions`, { method: 'POST', headers: { Authorization: `Bearer ${appToken}` }, body });
    if (!set.ok) throw new Error(`Meta refused the app webhook: ${redact(await set.text(), secrets).slice(0, 300)}`);
    ok(`now listens for ${[...new Set([...gap.fields, ...WANTED_FIELDS])].join(', ')} at the receiver`);
  }

  // 4. Business account subscription, pointed at the receiver
  say('4. WhatsApp Business Account');
  const wa = { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}` };
  const listed = await (await fetch(`${graph}/${WABA_ID}/subscribed_apps`, { headers: wa })).json();
  const mine = (listed?.data ?? []).find((item) => String(item?.whatsapp_business_api_data?.id ?? item?.id ?? '') === META_APP_ID);
  if (mine && (mine.override_callback_uri === callbackUrl || (!mine.override_callback_uri && gap.ours))) ok('subscribed to the app');
  else if (checkOnly) todo('not subscribed to the app yet');
  else {
    const sub = await fetch(`${graph}/${WABA_ID}/subscribed_apps`, {
      method: 'POST',
      headers: { ...wa, 'Content-Type': 'application/json' },
      body: JSON.stringify({ override_callback_uri: callbackUrl, verify_token: env.META_WEBHOOK_VERIFY_TOKEN }),
    });
    if (!sub.ok) throw new Error(`Meta refused the WhatsApp subscription: ${redact(await sub.text(), secrets).slice(0, 300)}`);
    ok('subscribed to the app, messages go to the receiver');
  }

  // 5. Reply mode
  say('5. Reply mode');
  if (mode && !checkOnly) {
    envText = setEnvValue(readFileSync(envPath, 'utf8'), 'ZYQENTRA_INBOX_MODE', mode);
    writeFileSync(envPath, envText);
  }
  const now = parseEnv(readFileSync(envPath, 'utf8')).ZYQENTRA_INBOX_MODE === 'assisted' ? 'assisted' : 'draft';
  ok(now === 'assisted'
    ? 'assisted: short, safe replies send themselves; prices, orders and anything unusual wait for you'
    : 'draft: the agent writes every reply, you press Send reply on the Inbox page');

  // 6. Lead questions
  say('6. ZyoraERP lead questions');
  if (leadBot === 'on' && !checkOnly) ok('on: new chats get the lead questions from the receiver, answers go to the whatsapp_leads table. Turn off the greeting and away messages in the WhatsApp Business app.');
  else if (leadBot === 'off' && !checkOnly) ok('off: the receiver only passes messages to the Inbox');
  else say('  --   unchanged (add --lead-bot to switch them on, --lead-bot-off to stop them)');
  say('Done. Restart the console so it picks up the settings.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(`  STOP ${error.message}`);
    process.exitCode = 1;
  });
}
