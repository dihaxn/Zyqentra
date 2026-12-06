// Checks the social connections without printing any secret.
//   node scripts/social-check.mjs          (or: social-check.cmd)
// Reads deploy/.env (read-only insights, used by the agents) and deploy/publishing.env
// (publishing, used by the console), then makes one harmless read call per connection.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GRAPH = 'https://graph.facebook.com';
const TIKTOK = 'https://open.tiktokapis.com/v2';

/** Parse KEY=VALUE lines (comments and blanks ignored, surrounding quotes removed). */
export function parseEnv(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || match[1].startsWith('#')) continue;
    out[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** Remove every known secret (and anything token-shaped) from text before it is shown. */
export function redact(text, secrets) {
  let result = String(text);
  for (const secret of secrets) if (secret && secret.length >= 6) result = result.split(secret).join('***');
  return result.replace(/\b(EA[A-Za-z0-9]{20,}|act\.[A-Za-z0-9._-]{20,}|eyJ[A-Za-z0-9._-]{20,})\b/g, '***');
}

const result = (status, message) => ({ status, message });
const missing = (...names) => result('missing', `Not set yet: ${names.join(', ')}`);

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function graphError(body, status) {
  const error = body?.error;
  if (error) return `${error.message ?? 'Meta returned an error'}${error.code ? ` (code ${error.code})` : ''}`;
  return `HTTP ${status}`;
}

export function createChecks({ env, publishing, fetchImpl = fetch }) {
  const version = /^v\d+\.\d+$/.test(publishing.META_GRAPH_VERSION ?? env.META_GRAPH_VERSION ?? '') ? publishing.META_GRAPH_VERSION ?? env.META_GRAPH_VERSION : 'v25.0';

  async function graph(token, path) {
    const response = await fetchImpl(`${GRAPH}/${version}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await readJson(response);
    if (!response.ok || body.error) throw new Error(graphError(body, response.status));
    return body;
  }

  async function tiktok(token, path, init = {}) {
    const response = await fetchImpl(`${TIKTOK}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
      body: '{}',
      ...init,
    });
    const body = await readJson(response);
    const code = body?.error?.code;
    if (!response.ok || (code && code !== 'ok')) throw new Error(`${body?.error?.message || `HTTP ${response.status}`}${code ? ` (${code})` : ''}`);
    return body;
  }

  const guard = (fn) => async () => {
    try {
      return await fn();
    } catch (error) {
      return result('failed', error instanceof Error ? error.message : String(error));
    }
  };

  return [
    {
      name: 'Facebook Page: publishing token (deploy\\publishing.env)',
      run: guard(async () => {
        const { META_PAGE_ID: page, META_PAGE_ACCESS_TOKEN: token } = publishing;
        if (!page || !token) return missing(...[!page && 'META_PAGE_ID', !token && 'META_PAGE_ACCESS_TOKEN'].filter(Boolean));
        const body = await graph(token, `${encodeURIComponent(page)}?fields=id,name`);
        const me = await graph(token, 'me?fields=id');
        if (me.id !== page) return result('failed', 'The token is not a token for this Page. Use the Page access token, not the user token.');
        return result('ok', `Connected to Page "${body.name}".`);
      }),
    },
    {
      name: 'Instagram: publishing (deploy\\publishing.env)',
      run: guard(async () => {
        const { META_IG_USER_ID: ig, META_PAGE_ACCESS_TOKEN: token } = publishing;
        if (!ig || !token) return missing(...[!ig && 'META_IG_USER_ID', !token && 'META_PAGE_ACCESS_TOKEN'].filter(Boolean));
        const body = await graph(token, `${encodeURIComponent(ig)}?fields=id,username`);
        return result('ok', `Connected to Instagram @${body.username}.`);
      }),
    },
    {
      name: 'Public media hosting for Instagram (deploy\\publishing.env)',
      run: guard(async () => {
        const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = publishing;
        const bucket = publishing.ZYQENTRA_MEDIA_BUCKET || 'zyqentra-media';
        if (!url || !key) return missing(...[!url && 'SUPABASE_URL', !key && 'SUPABASE_SERVICE_ROLE_KEY'].filter(Boolean));
        const response = await fetchImpl(`${url.replace(/\/+$/, '')}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
          headers: { Authorization: `Bearer ${key}`, apikey: key },
        });
        const body = await readJson(response);
        if (!response.ok) return result('failed', `Bucket "${bucket}" was not found or the key was refused (${body.message ?? body.error ?? `HTTP ${response.status}`}).`);
        if (body.public !== true) return result('failed', `Bucket "${bucket}" exists but is not Public. Instagram cannot read private files.`);
        return result('ok', `Public bucket "${bucket}" is ready.`);
      }),
    },
    {
      name: 'TikTok: publishing (deploy\\publishing.env)',
      run: guard(async () => {
        const token = publishing.TIKTOK_ACCESS_TOKEN;
        if (!token) return missing('TIKTOK_ACCESS_TOKEN');
        const body = await tiktok(token, 'post/publish/creator_info/query/');
        const nickname = body?.data?.creator_nickname;
        const privacy = publishing.TIKTOK_PRIVACY_LEVEL || 'SELF_ONLY';
        return result('ok', `Connected to TikTok${nickname ? ` account "${nickname}"` : ''}. Posts will be ${privacy}.`);
      }),
    },
    {
      name: 'Facebook Page insights for the agents (deploy\\.env)',
      run: guard(async () => {
        const { ZYQENTRA_META_READ_TOKEN: token, META_PAGE_ID: page } = env;
        if (!token || !page) return missing(...[!token && 'ZYQENTRA_META_READ_TOKEN', !page && 'META_PAGE_ID'].filter(Boolean));
        await graph(token, `${encodeURIComponent(page)}/posts?fields=id&limit=1`);
        return result('ok', 'The Strategist can read Page posts.');
      }),
    },
    {
      name: 'Instagram insights for the agents (deploy\\.env)',
      run: guard(async () => {
        const { ZYQENTRA_META_READ_TOKEN: token, META_IG_USER_ID: ig } = env;
        if (!token || !ig) return missing(...[!token && 'ZYQENTRA_META_READ_TOKEN', !ig && 'META_IG_USER_ID'].filter(Boolean));
        await graph(token, `${encodeURIComponent(ig)}/media?fields=id&limit=1`);
        return result('ok', 'The Strategist can read Instagram posts.');
      }),
    },
    {
      name: 'TikTok insights for the agents (deploy\\.env)',
      run: guard(async () => {
        const token = env.ZYQENTRA_TIKTOK_READ_TOKEN;
        if (!token) return missing('ZYQENTRA_TIKTOK_READ_TOKEN');
        await tiktok(token, 'video/list/?fields=id', { body: JSON.stringify({ max_count: 1 }) });
        return result('ok', 'The Strategist can read TikTok videos.');
      }),
    },
  ];
}

export async function main({ root = join(dirname(fileURLToPath(import.meta.url)), '..'), log = console.log } = {}) {
  const load = (name) => {
    const file = join(root, 'deploy', name);
    return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : null;
  };
  const env = load('.env');
  const publishing = load('publishing.env');
  if (!env) log('deploy\\.env is missing.');
  if (!publishing) log('deploy\\publishing.env is missing. Run social-setup.cmd first.');
  const secrets = Object.values({ ...env, ...publishing });
  let failed = 0;
  for (const check of createChecks({ env: env ?? {}, publishing: publishing ?? {} })) {
    const outcome = await check.run();
    if (outcome.status === 'failed') failed += 1;
    const mark = { ok: '[ OK ]', missing: '[ -- ]', failed: '[FAIL]' }[outcome.status];
    log(`${mark} ${check.name}\n       ${redact(outcome.message, secrets)}`);
  }
  log(failed ? `\n${failed} connection(s) failed. Fix the line named above and run this again.` : '\nNothing failed. "Not set yet" lines are simply platforms you have not connected.');
  return failed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = (await main()) ? 1 : 0;
}
