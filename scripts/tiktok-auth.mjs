// TikTok sign-in helper (Login Kit for Desktop, with PKCE). Run from the repo root:
//   node scripts/tiktok-auth.mjs connect    one-time: opens TikTok, you click Allow, tokens are saved
//   node scripts/tiktok-auth.mjs refresh    gets a fresh access token (they last about a day)
// Needs TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in deploy/publishing.env. Saves:
//   deploy/publishing.env: TIKTOK_ACCESS_TOKEN, TIKTOK_REFRESH_TOKEN (the console publishes with these)
//   deploy/.env:           ZYQENTRA_TIKTOK_READ_TOKEN (the Strategist reads video stats with it)
// Tokens are written to the files and never printed.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseEnv, redact } from './social-check.mjs';

export const REDIRECT_PORT = 3455;
export const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/callback/`;
export const SCOPES = ['user.info.basic', 'video.publish', 'video.list'];
const AUTHORIZE = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN = 'https://open.tiktokapis.com/v2/oauth/token/';

const base64url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** PKCE pair as TikTok's desktop flow wants it: the challenge is the hex SHA-256 of the verifier. */
export function pkcePair(random = randomBytes) {
  const verifier = base64url(random(48));
  return { verifier, challenge: createHash('sha256').update(verifier).digest('hex') };
}

export function buildAuthUrl({ clientKey, state, challenge }) {
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_key: clientKey,
    scope: SCOPES.join(','),
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

/** Set KEY=value in an env file's text: replace the line if present, else append. Keeps other lines and line endings. */
export function setEnvValue(text, name, value) {
  if (/[\r\n]/.test(value)) throw new Error(`${name} must be one line.`);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const pattern = new RegExp(`^${name}=.*$`, 'm');
  if (pattern.test(text)) return text.replace(pattern, () => `${name}=${value}`);
  return `${text}${text === '' || text.endsWith('\n') ? '' : eol}${name}=${value}${eol}`;
}

async function tokenRequest(fetchImpl, form) {
  const response = await fetchImpl(TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams(form),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error || !body.access_token) {
    throw new Error(`TikTok refused the request: ${body.error_description ?? body.error ?? `HTTP ${response.status}`}`);
  }
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresIn: body.expires_in, scope: body.scope };
}

export const exchangeCode = ({ clientKey, clientSecret, code, verifier, fetchImpl = fetch }) =>
  tokenRequest(fetchImpl, { client_key: clientKey, client_secret: clientSecret, code, grant_type: 'authorization_code', redirect_uri: REDIRECT_URI, code_verifier: verifier });

export const refreshTokens = ({ clientKey, clientSecret, refreshToken, fetchImpl = fetch }) =>
  tokenRequest(fetchImpl, { client_key: clientKey, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken });

/** Wait for TikTok to send the browser back to localhost, check `state`, and return the code. */
export function waitForCode({ state, port = REDIRECT_PORT, timeoutMs = 5 * 60 * 1000 }) {
  return new Promise((resolve, reject) => {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', `http://localhost:${port}`);
      if (url.pathname !== '/callback/' && url.pathname !== '/callback') {
        response.writeHead(404).end();
        return;
      }
      const fail = (message) => {
        response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
        clearTimeout(timer);
        server.close();
        reject(new Error(message));
      };
      if (url.searchParams.get('state') !== state) return fail('The sign-in did not match this request. Close this tab and run the command again.');
      const error = url.searchParams.get('error');
      if (error) return fail(`TikTok said: ${url.searchParams.get('error_description') ?? error}`);
      const code = url.searchParams.get('code');
      if (!code) return fail('TikTok did not send a code.');
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('TikTok is connected. You can close this tab and go back to Zyqentra.');
      clearTimeout(timer);
      server.close();
      resolve(code);
    });
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('Timed out waiting for you to click Allow on TikTok.'));
    }, timeoutMs);
    server.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.listen(port, '127.0.0.1');
  });
}

function saveTokens({ publishingFile, envFile, tokens }) {
  const publishing = readFileSync(publishingFile, 'utf8');
  let next = setEnvValue(publishing, 'TIKTOK_ACCESS_TOKEN', tokens.accessToken);
  if (tokens.refreshToken) next = setEnvValue(next, 'TIKTOK_REFRESH_TOKEN', tokens.refreshToken);
  writeFileSync(publishingFile, next);
  if (existsSync(envFile)) writeFileSync(envFile, setEnvValue(readFileSync(envFile, 'utf8'), 'ZYQENTRA_TIKTOK_READ_TOKEN', tokens.accessToken));
}

export async function main({ mode, root = join(dirname(fileURLToPath(import.meta.url)), '..'), log = console.log, openBrowser } = {}) {
  const publishingFile = join(root, 'deploy', 'publishing.env');
  const envFile = join(root, 'deploy', '.env');
  if (!existsSync(publishingFile)) throw new Error('deploy\\publishing.env is missing. Run social-setup.cmd first.');
  const settings = parseEnv(readFileSync(publishingFile, 'utf8'));
  const { TIKTOK_CLIENT_KEY: clientKey, TIKTOK_CLIENT_SECRET: clientSecret } = settings;
  if (!clientKey || !clientSecret) throw new Error('Set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in deploy\\publishing.env first.');
  const secrets = [clientSecret, settings.TIKTOK_ACCESS_TOKEN, settings.TIKTOK_REFRESH_TOKEN];

  let tokens;
  if (mode === 'refresh') {
    if (!settings.TIKTOK_REFRESH_TOKEN) throw new Error('No TIKTOK_REFRESH_TOKEN yet. Run the connect step first.');
    tokens = await refreshTokens({ clientKey, clientSecret, refreshToken: settings.TIKTOK_REFRESH_TOKEN });
  } else if (mode === 'connect') {
    const { verifier, challenge } = pkcePair();
    const state = base64url(randomBytes(16));
    const url = buildAuthUrl({ clientKey, state, challenge });
    const codePromise = waitForCode({ state });
    log('Opening TikTok. Sign in if asked, then click Allow. This window waits for up to 5 minutes.');
    (openBrowser ?? ((target) => execFile('cmd', ['/c', 'start', '', target.replace(/&/g, '^&')])))(url);
    const code = await codePromise;
    tokens = await exchangeCode({ clientKey, clientSecret, code, verifier });
  } else {
    throw new Error('Use: node scripts/tiktok-auth.mjs connect | refresh');
  }
  saveTokens({ publishingFile, envFile, tokens });
  const hours = tokens.expiresIn ? Math.round(tokens.expiresIn / 3600) : '?';
  log(redact(`Saved. The access token lasts about ${hours} hours. Scopes granted: ${tokens.scope ?? 'unknown'}.`, secrets));
  return tokens;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main({ mode: process.argv[2] }).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
