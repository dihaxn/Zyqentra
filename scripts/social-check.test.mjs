import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChecks, parseEnv, redact } from './social-check.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const run = async (checks, prefix) => (await checks.find((check) => check.name.startsWith(prefix)).run());

test('parses env files and ignores comments and quotes', () => {
  assert.deepEqual(parseEnv('# note\nA=1\r\nB = "two"\n\nC=\n#D=4'), { A: '1', B: 'two', C: '' });
});

test('redacts secrets and token-shaped strings', () => {
  const text = redact('bad token supersecretvalue and EAAGm0PX4ZCpsBAabcdefghijklmnop', ['supersecretvalue']);
  assert.ok(!text.includes('supersecretvalue'));
  assert.ok(!text.includes('EAAGm0PX4ZCpsBA'));
});

test('reports missing values by name and makes no network call', async () => {
  const fetchImpl = async () => assert.fail('must not call the network');
  const checks = createChecks({ env: {}, publishing: {}, fetchImpl });
  for (const check of checks) assert.equal((await check.run()).status, 'missing');
  assert.match((await run(checks, 'Facebook Page: publishing')).message, /META_PAGE_ID, META_PAGE_ACCESS_TOKEN/);
});

test('refuses a user token where a Page token is needed', async () => {
  const fetchImpl = async (url) => (String(url).includes('/me?') ? json({ id: '999' }) : json({ id: '123', name: 'Zyqentra' }));
  const checks = createChecks({ env: {}, publishing: { META_PAGE_ID: '123', META_PAGE_ACCESS_TOKEN: 'tok-123456' }, fetchImpl });
  const outcome = await run(checks, 'Facebook Page: publishing');
  assert.equal(outcome.status, 'failed');
  assert.match(outcome.message, /Page access token/);
});

test('accepts a Page token whose id matches and sends it as a header, not in the URL', async () => {
  const urls = [];
  const fetchImpl = async (url, init) => {
    urls.push(String(url));
    assert.equal(init.headers.Authorization, 'Bearer tok-123456');
    return json(String(url).includes('/me?') ? { id: '123' } : { id: '123', name: 'Zyqentra' });
  };
  const checks = createChecks({ env: {}, publishing: { META_PAGE_ID: '123', META_PAGE_ACCESS_TOKEN: 'tok-123456' }, fetchImpl });
  assert.equal((await run(checks, 'Facebook Page: publishing')).status, 'ok');
  assert.ok(urls.every((url) => !url.includes('tok-123456')));
});

test('turns Meta and TikTok errors into failed results instead of throwing', async () => {
  const fetchImpl = async (url) => (String(url).includes('tiktok') ? json({ error: { code: 'access_token_invalid', message: 'expired' } }, 401) : json({ error: { message: 'Invalid OAuth access token.', code: 190 } }, 400));
  const checks = createChecks({ env: { ZYQENTRA_META_READ_TOKEN: 'a-token', META_PAGE_ID: '123', ZYQENTRA_TIKTOK_READ_TOKEN: 't-token' }, publishing: { TIKTOK_ACCESS_TOKEN: 't-token' }, fetchImpl });
  assert.match((await run(checks, 'Facebook Page insights')).message, /code 190/);
  assert.match((await run(checks, 'TikTok: publishing')).message, /access_token_invalid/);
});

test('requires the media bucket to be public', async () => {
  const publishing = { SUPABASE_URL: 'https://x.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'service-key-123' };
  const privateBucket = createChecks({ env: {}, publishing, fetchImpl: async () => json({ public: false }) });
  assert.match((await run(privateBucket, 'Public media')).message, /not Public/);
  const publicBucket = createChecks({ env: {}, publishing, fetchImpl: async () => json({ public: true }) });
  assert.equal((await run(publicBucket, 'Public media')).status, 'ok');
});
