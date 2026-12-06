import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseNewCard } from '../lib/board.mjs';
import { chatItems, parseChatMessage } from '../lib/chat.mjs';
import { claimPost, groupPosts, listPosts, parseApproval, readPost, summarizeResults, writePost } from '../lib/content.mjs';
import { assertAllowedMethod } from '../lib/gateway-methods.mjs';
import { createPublisher, publishReadiness, publishSettings, tiktokChunks } from '../lib/publish.mjs';
import { TEAM, TEAM_IDS, TIER_LABELS, crewBySection, mainSessionKey } from '../lib/team.mjs';

function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function tempContent() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zq-content-'));
  mkdirSync(path.join(dir, 'posts'));
  mkdirSync(path.join(dir, 'media'));
  return dir;
}

function samplePost(overrides = {}) {
  return {
    v: 1,
    id: '20261201-0123456789',
    status: 'pending',
    createdAt: 1000,
    updatedAt: 1000,
    platforms: ['facebook', 'instagram'],
    caption: 'Billing in 3 clicks. #ZyoraERP',
    captions: {},
    media: { file: '20261201-0123456789.png', kind: 'image', mimeType: 'image/png', bytes: 4 },
    ...overrides,
  };
}

test('console team ids match the Gateway team config', async () => {
  const { TEAM_IDS: configured } = await import('../../../scripts/gateway-config.mjs');
  assert.deepEqual([...TEAM_IDS].sort(), [...configured].sort());
  assert.equal(mainSessionKey('lead'), 'agent:lead:main');
  assert.throws(() => mainSessionKey('main'), /Unknown agent/);
});

test('the crew sidebar groups agents into sections that match the Gateway, each with a model tier', async () => {
  const { TEAM: configured, MODEL_TIERS } = await import('../../../scripts/gateway-config.mjs');
  for (const agent of configured) {
    const shown = TEAM.find((member) => member.id === agent.id);
    assert.equal(shown.section, agent.section, agent.id);
    assert.equal(shown.tier, agent.tier, agent.id);
    assert.ok(MODEL_TIERS[shown.tier], agent.id);
    assert.ok(TIER_LABELS[shown.tier], agent.id);
  }
  const sections = crewBySection();
  assert.deepEqual(
    sections.map((section) => [section.label, section.agents.map((agent) => agent.id)]),
    [
      ['Lead', ['lead']],
      ['Marketing', ['strategist', 'marketer', 'seo', 'ads', 'inbox']],
      ['Engineering', ['dev', 'qa']],
    ],
  );
  // Every agent shows up exactly once.
  assert.equal(sections.flatMap((section) => section.agents).length, TEAM.length);
});

test('the console may chat and read the roster, nothing more', () => {
  for (const method of ['agents.list', 'chat.history', 'chat.send']) assert.doesNotThrow(() => assertAllowedMethod(method));
  for (const method of ['agents.create', 'agents.delete', 'chat.inject', 'sessions.delete', 'cron.add']) {
    assert.throws(() => assertAllowedMethod(method), /may not call/);
  }
});

test('new cards can be assigned to a team agent only', () => {
  assert.equal(parseNewCard(form({ title: 'Reel', agentId: 'marketer' })).params.agentId, 'marketer');
  assert.equal('agentId' in parseNewCard(form({ title: 'Reel', agentId: '' })).params, false);
  assert.match(parseNewCard(form({ title: 'Reel', agentId: 'main' })).error, /Unknown assignee/);
});

test('chat history becomes readable items: tool calls summarized, tool output and search hidden', () => {
  const items = chatItems([
    { role: 'user', content: 'Make a reel', timestamp: 1, __openclaw: { id: 'u1' } },
    { role: 'assistant', content: [{ type: 'toolCall', name: 'tool_search', arguments: {} }], timestamp: 2 },
    { role: 'custom', display: true, content: [{ type: 'toolCall', name: 'zyqentra_social_queue_post' }], timestamp: 3 },
    { role: 'toolResult', content: [{ type: 'text', text: '{"secret":"tool output"}' }], isError: false, timestamp: 4 },
    { role: 'toolResult', toolName: 'video_generate', content: [{ type: 'text', text: 'quota exceeded' }], isError: true, timestamp: 5 },
    { role: 'assistant', content: [{ type: 'text', text: 'Queued post 2026.' }], timestamp: 6 },
    { role: 'assistant', content: [{ type: 'text', text: 'NO_REPLY' }], timestamp: 7 },
    { role: 'assistant', content: [], stopReason: 'error', errorMessage: 'No API key found', timestamp: 8 },
    { role: 'custom', content: "Your request couldn't be completed: no key", timestamp: 9 },
  ]);
  assert.deepEqual(
    items.map((item) => [item.kind, item.text]),
    [
      ['user', 'Make a reel'],
      ['activity', 'Used zyqentra_social_queue_post'],
      ['error', 'video_generate: quota exceeded'],
      ['agent', 'Queued post 2026.'],
      ['error', 'No API key found'],
      ['error', "Your request couldn't be completed: no key"],
    ],
  );
  assert.equal(JSON.stringify(items).includes('tool output'), false);
  assert.match(parseChatMessage('   ').error, /Write a message/);
  assert.match(parseChatMessage('x'.repeat(8001)).error, /8000/);
});

test('posts list newest first, skip junk, and group by what needs doing', () => {
  const dir = tempContent();
  writePost(dir, samplePost());
  writePost(dir, samplePost({ id: '20261201-aaaaaaaaaa', createdAt: 2000, status: 'failed' }));
  writePost(dir, samplePost({ id: '20261201-bbbbbbbbbb', createdAt: 3000, status: 'published' }));
  writeFileSync(path.join(dir, 'posts', '20261201-cccccccccc.json'), '{broken');
  writeFileSync(path.join(dir, 'posts', '../../etc.json'.replaceAll('/', '_')), '{}');
  const posts = listPosts(dir);
  assert.deepEqual(posts.map((post) => post.id), ['20261201-bbbbbbbbbb', '20261201-aaaaaaaaaa', '20261201-0123456789']);
  const groups = groupPosts(posts);
  assert.deepEqual([groups.review.length, groups.attention.length, groups.done.length], [1, 1, 1]);
  assert.throws(() => readPost(dir, '../secret'), /Unknown post/);
});

test('approval checks platforms and captions, and keeps per-platform edits', () => {
  const post = samplePost({ results: { facebook: { status: 'published' } } });
  assert.match(parseApproval(post, form({})).error, /at least one/);
  assert.match(parseApproval(post, form({ 'platform-tiktok': 'on' })).error, /not made for TikTok/);
  assert.match(parseApproval(post, form({ 'platform-facebook': 'on' })).error, /Already published/);
  assert.match(parseApproval(post, form({ 'platform-instagram': 'on', 'caption-instagram': ' ' })).error, /empty/);
  const ok = parseApproval(post, form({ 'platform-instagram': 'on', 'caption-instagram': 'Shorter #ZyoraERP', 'caption-facebook': post.caption }));
  assert.deepEqual(ok, { platforms: ['instagram'], captions: { instagram: 'Shorter #ZyoraERP' } });
});

test('a post can be claimed by one publisher at a time; stale locks expire; finished posts cannot be claimed', () => {
  const dir = tempContent();
  writePost(dir, samplePost());
  const first = claimPost(dir, '20261201-0123456789');
  assert.throws(() => claimPost(dir, '20261201-0123456789'), /already being published/);
  const lock = path.join(dir, 'posts', '20261201-0123456789.lock');
  const old = new Date(Date.now() - 20 * 60_000);
  utimesSync(lock, old, old);
  const second = claimPost(dir, '20261201-0123456789');
  second.release();
  first.release();
  writePost(dir, samplePost({ status: 'published' }));
  assert.throws(() => claimPost(dir, '20261201-0123456789'), /published; it cannot be published/);
  writePost(dir, samplePost({ status: 'rejected' }));
  assert.throws(() => claimPost(dir, '20261201-0123456789'), /rejected/);
});

test('overall status from platform results', () => {
  assert.equal(summarizeResults(['facebook', 'instagram'], { facebook: { status: 'published' }, instagram: { status: 'published' } }), 'published');
  assert.equal(summarizeResults(['facebook', 'instagram'], { facebook: { status: 'published' }, instagram: { status: 'failed' } }), 'partial');
  assert.equal(summarizeResults(['facebook'], { facebook: { status: 'failed' } }), 'failed');
});

test('publish settings report what is missing without exposing secrets', () => {
  const settings = publishSettings({ META_PAGE_ACCESS_TOKEN: 'secret-token', META_PAGE_ID: '12345', META_GRAPH_VERSION: '../x' });
  assert.equal(settings.meta.version, 'v25.0');
  const readiness = publishReadiness(settings);
  assert.equal(readiness.facebook, null);
  assert.match(readiness.instagram, /META_IG_USER_ID/);
  assert.match(readiness.tiktok, /TIKTOK_ACCESS_TOKEN/);
  assert.equal(JSON.stringify(readiness).includes('secret-token'), false);
});

function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    const [status, body] = handler(url, init, calls.length);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fetchImpl, calls };
}

const noSleep = async () => undefined;

test('Facebook image without public hosting uploads the file; token only in the header', async () => {
  const { fetchImpl, calls } = fakeFetch((url) =>
    url.endsWith('/12345/photos') ? [200, { id: '1', post_id: '12345_1' }] : [404, { error: { message: 'no route' } }],
  );
  const publisher = createPublisher({ settings: publishSettings({ META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: '12345' }), fetchImpl, sleep: noSleep });
  const media = { file: 'a.png', kind: 'image', mimeType: 'image/png', bytes: Buffer.from('png!') };
  const results = await publisher.publish(samplePost(), ['facebook'], media, () => 5);
  assert.deepEqual(results.facebook, { status: 'published', id: '12345_1', url: 'https://www.facebook.com/12345_1', at: 5 });
  assert.equal(calls[0].headers.Authorization, 'Bearer tok');
  assert.equal(calls.some((call) => call.url.includes('tok')), false);
  assert.ok(calls[0].body instanceof FormData);
});

test('Instagram converts to JPEG, hosts publicly, waits for the container, then publishes', async () => {
  let polls = 0;
  const { fetchImpl, calls } = fakeFetch((url, init) => {
    if (url.startsWith('https://proj.supabase.co/storage/v1/object/zyqentra-media/')) return [200, {}];
    if (url.endsWith('/999/media') && init.method === 'POST') return [200, { id: '4444' }];
    if (url.includes('/4444?fields=status_code')) return [200, { status_code: ++polls < 2 ? 'IN_PROGRESS' : 'FINISHED' }];
    if (url.endsWith('/999/media_publish')) return [200, { id: '5555' }];
    if (url.includes('/5555?fields=permalink')) return [200, { permalink: 'https://instagram.com/p/x' }];
    return [404, { error: { message: `unexpected ${url}` } }];
  });
  const settings = publishSettings({
    META_PAGE_ACCESS_TOKEN: 'tok',
    META_IG_USER_ID: '999',
    SUPABASE_URL: 'https://proj.supabase.co/',
    SUPABASE_SERVICE_ROLE_KEY: 'srk',
  });
  let converted = 0;
  const publisher = createPublisher({ settings, fetchImpl, sleep: noSleep, toJpeg: async () => (converted++, Buffer.from('jpeg')) });
  const media = { file: '20261201-0123456789.png', kind: 'image', mimeType: 'image/png', bytes: Buffer.from('png!') };
  const results = await publisher.publish(samplePost(), ['instagram'], media);
  assert.equal(results.instagram.status, 'published', results.instagram.error);
  assert.deepEqual([results.instagram.id, results.instagram.url, converted], ['5555', 'https://instagram.com/p/x', 1]);
  const container = calls.find((call) => call.url.endsWith('/999/media'));
  assert.equal(
    new URLSearchParams(container.body).get('image_url'),
    'https://proj.supabase.co/storage/v1/object/public/zyqentra-media/20261201-0123456789.jpg',
  );
  assert.equal(calls[0].headers['Content-Type'], 'image/jpeg');
});

test('one failing platform does not stop the others or throw', async () => {
  const { fetchImpl } = fakeFetch((url) => (url.endsWith('/12345/feed') ? [200, { id: '12345_9' }] : [400, { error: { message: 'bad' } }]));
  const publisher = createPublisher({ settings: publishSettings({ META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: '12345' }), fetchImpl, sleep: noSleep });
  const results = await publisher.publish(samplePost({ media: null, platforms: ['facebook', 'instagram', 'tiktok'] }), ['instagram', 'facebook', 'tiktok'], null);
  assert.equal(results.facebook.status, 'published');
  assert.match(results.instagram.error, /META_IG_USER_ID/);
  assert.match(results.tiktok.error, /TIKTOK_ACCESS_TOKEN/);
});

test('TikTok chunking follows the API rules', () => {
  const MB = 1024 * 1024;
  assert.deepEqual(tiktokChunks(3 * MB), { chunkSize: 3 * MB, count: 1, ranges: [[0, 3 * MB - 1]] });
  const big = tiktokChunks(50_000_123 + 30 * MB);
  assert.equal(big.chunkSize, 10 * MB);
  assert.equal(big.count, Math.floor((50_000_123 + 30 * MB) / (10 * MB)));
  assert.equal(big.ranges.at(-1)[1], 50_000_123 + 30 * MB - 1);
  assert.ok(big.ranges.at(-1)[1] - big.ranges.at(-1)[0] + 1 >= 10 * MB);
});

test('TikTok picks an allowed privacy level, uploads, and waits for completion', async () => {
  const { fetchImpl, calls } = fakeFetch((url) => {
    if (url.endsWith('/creator_info/query/')) return [200, { data: { privacy_level_options: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'] }, error: { code: 'ok' } }];
    if (url.endsWith('/video/init/')) return [200, { data: { publish_id: 'p1', upload_url: 'https://open-upload.tiktokapis.com/upload/x' }, error: { code: 'ok' } }];
    if (url.startsWith('https://open-upload.tiktokapis.com/')) return [201, {}];
    if (url.endsWith('/status/fetch/')) return [200, { data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [777] }, error: { code: 'ok' } }];
    return [404, {}];
  });
  const publisher = createPublisher({ settings: publishSettings({ TIKTOK_ACCESS_TOKEN: 'tt', TIKTOK_PRIVACY_LEVEL: 'FOLLOWER_OF_CREATOR' }), fetchImpl, sleep: noSleep });
  const video = { file: 'v.mp4', kind: 'video', mimeType: 'video/mp4', bytes: Buffer.alloc(1000, 1) };
  const results = await publisher.publish(samplePost({ platforms: ['tiktok'], captions: { tiktok: '3 clicks #ZyoraERP' } }), ['tiktok'], video);
  assert.equal(results.tiktok.status, 'published', results.tiktok.error);
  assert.equal(results.tiktok.id, '777');
  const init = JSON.parse(calls.find((call) => call.url.endsWith('/video/init/')).body);
  assert.equal(init.post_info.privacy_level, 'SELF_ONLY');
  assert.equal(init.post_info.title, '3 clicks #ZyoraERP');
  assert.deepEqual(init.source_info, { source: 'FILE_UPLOAD', video_size: 1000, chunk_size: 1000, total_chunk_count: 1 });
  assert.equal(calls.find((call) => call.method === 'PUT').headers['Content-Range'], 'bytes 0-999/1000');
});

test('TikTok refuses images and unexpected upload hosts', async () => {
  const { fetchImpl } = fakeFetch((url) => {
    if (url.endsWith('/creator_info/query/')) return [200, { data: { privacy_level_options: ['SELF_ONLY'] } }];
    if (url.endsWith('/video/init/')) return [200, { data: { publish_id: 'p1', upload_url: 'https://evil.example/upload' } }];
    return [404, {}];
  });
  const publisher = createPublisher({ settings: publishSettings({ TIKTOK_ACCESS_TOKEN: 'tt' }), fetchImpl, sleep: noSleep });
  const image = { file: 'a.png', kind: 'image', mimeType: 'image/png', bytes: Buffer.from('x') };
  assert.match((await publisher.publish(samplePost(), ['tiktok'], image)).tiktok.error, /need a video/);
  const video = { file: 'v.mp4', kind: 'video', mimeType: 'video/mp4', bytes: Buffer.alloc(10) };
  assert.match((await publisher.publish(samplePost(), ['tiktok'], video)).tiktok.error, /unexpected upload host/);
});

test('rejecting keeps the note; the queue file stays valid JSON', () => {
  const dir = tempContent();
  writePost(dir, samplePost());
  const post = readPost(dir, '20261201-0123456789');
  writePost(dir, { ...post, status: 'rejected', review: { decision: 'rejected', at: 1, note: 'Use Sinhala' } });
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'posts', '20261201-0123456789.json'), 'utf8')).review.note, 'Use Sinhala');
});
