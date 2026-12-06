import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { buildAuthUrl, exchangeCode, pkcePair, refreshTokens, REDIRECT_URI, setEnvValue, waitForCode } from './tiktok-auth.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('PKCE challenge is the hex SHA-256 of the verifier', () => {
  const { verifier, challenge } = pkcePair();
  assert.ok(verifier.length >= 43 && /^[A-Za-z0-9_-]+$/.test(verifier));
  assert.equal(challenge, createHash('sha256').update(verifier).digest('hex'));
});

test('authorize URL carries the scopes, loopback redirect, state and challenge', () => {
  const url = new URL(buildAuthUrl({ clientKey: 'ck', state: 's1', challenge: 'abc' }));
  assert.equal(url.origin + url.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(url.searchParams.get('scope'), 'user.info.basic,video.publish,video.list');
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT_URI);
  assert.match(REDIRECT_URI, /^http:\/\/localhost:\d+\/callback\/$/);
  assert.equal(url.searchParams.get('state'), 's1');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
});

test('setEnvValue replaces or appends and keeps line endings and other lines', () => {
  assert.equal(setEnvValue('A=1\r\nB=2\r\n', 'B', '9'), 'A=1\r\nB=9\r\n');
  assert.equal(setEnvValue('A=1\nB=2', 'C', '3'), 'A=1\nB=2\nC=3\n');
  assert.equal(setEnvValue('X_A=1\nA=2\n', 'A', '7'), 'X_A=1\nA=7\n');
  assert.throws(() => setEnvValue('A=1', 'A', 'x\ny'), /one line/);
});

test('token exchange sends the verifier and secret in the body, never in the URL', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url: String(url), body: init.body.toString() };
    return json({ access_token: 'act.aaa', refresh_token: 'rft.bbb', expires_in: 86400, scope: 'video.publish' });
  };
  const tokens = await exchangeCode({ clientKey: 'ck', clientSecret: 'cs', code: 'the-code', verifier: 'ver', fetchImpl });
  assert.equal(tokens.accessToken, 'act.aaa');
  assert.ok(!seen.url.includes('cs') && !seen.url.includes('the-code'));
  assert.match(seen.body, /code_verifier=ver/);
  assert.match(seen.body, /grant_type=authorization_code/);
});

test('refresh uses the refresh grant and TikTok errors are reported without secrets', async () => {
  const ok = await refreshTokens({ clientKey: 'ck', clientSecret: 'cs', refreshToken: 'rft', fetchImpl: async (_url, init) => {
    assert.match(init.body.toString(), /grant_type=refresh_token/);
    return json({ access_token: 'act.new', refresh_token: 'rft.new', expires_in: 86400 });
  } });
  assert.equal(ok.refreshToken, 'rft.new');
  await assert.rejects(
    refreshTokens({ clientKey: 'ck', clientSecret: 'cs', refreshToken: 'rft', fetchImpl: async () => json({ error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.' }, 400) }),
    /invalid or expired/,
  );
});

test('the local listener rejects a callback with the wrong state and accepts the right one', async () => {
  const port = 34551;
  const bad = waitForCode({ state: 'right', port, timeoutMs: 5000 });
  bad.catch(() => {});
  const wrong = await fetch(`http://127.0.0.1:${port}/callback/?state=wrong&code=x`);
  assert.equal(wrong.status, 400);
  await assert.rejects(bad, /did not match/);

  const goodPort = 34552;
  const good = waitForCode({ state: 'right', port: goodPort, timeoutMs: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const response = await fetch(`http://127.0.0.1:${goodPort}/callback/?state=right&code=abc123`);
  assert.equal(response.status, 200);
  assert.equal(await good, 'abc123');
});
