import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksLikeAppSecret, receiverUrl, setEnvValue, subscriptionGap, supabaseHeaders } from './whatsapp-inbox.mjs';

test('replaces an env line in place and keeps the rest', () => {
  const text = '# note\nMETA_APP_SECRET=\nOTHER=1\n';
  assert.equal(setEnvValue(text, 'META_APP_SECRET', 'abc'), '# note\nMETA_APP_SECRET=abc\nOTHER=1\n');
});

test('adds a missing env line at the end', () => {
  assert.equal(setEnvValue('A=1\n', 'ZYQENTRA_INBOX_MODE', 'assisted'), 'A=1\nZYQENTRA_INBOX_MODE=assisted\n');
});

test('accepts only 32-character hex app secrets', () => {
  assert.ok(looksLikeAppSecret('0123456789abcdef0123456789abcdef'));
  assert.ok(!looksLikeAppSecret(''));
  assert.ok(!looksLikeAppSecret('EAAG' + 'x'.repeat(40)));
  assert.ok(!looksLikeAppSecret('0123456789ABCDEF0123456789ABCDEF0'));
});

test('builds the receiver address from the Supabase URL', () => {
  assert.equal(receiverUrl('https://abc.supabase.co/'), 'https://abc.supabase.co/functions/v1/meta-webhook');
});

test('sends new secret keys on apikey only', () => {
  assert.deepEqual(supabaseHeaders('sb_secret_x'), { apikey: 'sb_secret_x' });
  assert.deepEqual(supabaseHeaders('eyJ.x.y'), { apikey: 'eyJ.x.y', Authorization: 'Bearer eyJ.x.y' });
});

test('finds which WhatsApp webhook fields the app is missing', () => {
  const url = 'https://abc.supabase.co/functions/v1/meta-webhook';
  assert.deepEqual(subscriptionGap([], url), { exists: false, callback: null, fields: [], missing: ['messages', 'smb_message_echoes'], ours: false });
  const data = [
    { object: 'page', callback_url: 'x', fields: [{ name: 'messages' }] },
    { object: 'whatsapp_business_account', callback_url: 'https://old.ngrok-free.app/webhook', fields: [{ name: 'messages', version: 'v25.0' }] },
  ];
  const gap = subscriptionGap(data, url);
  assert.deepEqual(gap.missing, ['smb_message_echoes']);
  assert.equal(gap.ours, false);
  assert.equal(subscriptionGap([{ ...data[1], callback_url: url, fields: ['messages', 'smb_message_echoes'] }], url).missing.length, 0);
});
