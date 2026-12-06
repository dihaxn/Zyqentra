import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { MEDIA_FILE, duePosts, formatWhen, parseApproval, postFormat, postMedia, readPost, writePost } from '../lib/content.mjs';
import { createPublisher, publishSettings } from '../lib/publish.mjs';
import { publishDuePosts, publishPost, schedulePost, scheduledPlatforms, unschedulePost } from '../lib/publish-run.mjs';

const NOW = Date.UTC(2026, 11, 6, 10);
const ID = '20261201-0123456789';

function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function samplePost(overrides = {}) {
  return {
    v: 1,
    id: ID,
    status: 'pending',
    createdAt: 1000,
    updatedAt: 1000,
    platforms: ['facebook', 'instagram'],
    caption: 'Billing in 3 clicks. #ZyoraERP',
    captions: {},
    media: { file: `${ID}.png`, kind: 'image', mimeType: 'image/png', bytes: 4 },
    ...overrides,
  };
}

function tempContent(post = samplePost()) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zq-publish-'));
  mkdirSync(path.join(dir, 'posts'));
  mkdirSync(path.join(dir, 'media'));
  for (const media of postMedia(post)) writeFileSync(path.join(dir, 'media', media.file), Buffer.from('file'));
  writePost(dir, post);
  return dir;
}

/** A publisher that records what it was asked to do. */
function fakePublisher(outcome = () => ({ status: 'published', id: 'x' })) {
  const runs = [];
  return {
    runs,
    publish: async (post, platforms, media, now, more) => {
      runs.push({ id: post.id, platforms, media: media?.file ?? null, more: more.map((file) => file.file), hasBytes: media ? Buffer.isBuffer(media.bytes) : null });
      return Object.fromEntries(platforms.map((platform) => [platform, { ...outcome(platform), at: now() }]));
    },
  };
}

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

test('formats: post, reel, story and carousel; media names allow carousel images only up to 10', () => {
  assert.equal(postFormat(samplePost()), 'post');
  assert.equal(postFormat(samplePost({ format: 'reel' })), 'reel');
  assert.equal(postFormat(samplePost({ format: 'story' })), 'story');
  assert.equal(postFormat(samplePost({ format: 'banner' })), 'post');
  const carousel = samplePost({ more: [{ file: `${ID}-2.png`, kind: 'image' }, { file: `${ID}-3.png`, kind: 'image' }] });
  assert.equal(postFormat(carousel), 'carousel');
  assert.deepEqual(postMedia(carousel).map((media) => media.file), [`${ID}.png`, `${ID}-2.png`, `${ID}-3.png`]);
  assert.deepEqual(postMedia(samplePost({ media: null })), []);
  for (const good of [`${ID}.jpg`, `${ID}-2.png`, `${ID}-10.webp`, `${ID}.mp4`]) assert.equal(MEDIA_FILE.test(good), true, good);
  for (const bad of [`${ID}-1.png`, `${ID}-11.png`, `${ID}-2.exe`, `../${ID}.png`, `${ID}.png/..`]) assert.equal(MEDIA_FILE.test(bad), false, bad);
});

test('a publish time is optional, must be in the future and at most 60 days ahead', () => {
  const post = samplePost();
  const base = { 'platform-facebook': 'on' };
  assert.equal(parseApproval(post, form(base), NOW).publishAt, undefined);
  assert.equal(parseApproval(post, form({ ...base, publishAt: '' }), NOW).publishAt, undefined);
  assert.equal(parseApproval(post, form({ ...base, publishAt: new Date(NOW + 3_600_000).toISOString() }), NOW).publishAt, NOW + 3_600_000);
  // "In a few seconds" simply means now.
  assert.equal(parseApproval(post, form({ ...base, publishAt: new Date(NOW + 5000).toISOString() }), NOW).publishAt, undefined);
  assert.match(parseApproval(post, form({ ...base, publishAt: new Date(NOW - 3_600_000).toISOString() }), NOW).error, /past/);
  assert.match(parseApproval(post, form({ ...base, publishAt: new Date(NOW + 61 * 86_400_000).toISOString() }), NOW).error, /60 days/);
  assert.match(parseApproval(post, form({ ...base, publishAt: 'tomorrow-ish' }), NOW).error, /valid date/);
});

test('times are shown in Sri Lanka time by default, whatever the server uses', () => {
  assert.match(formatWhen(Date.UTC(2026, 11, 6, 10, 0)), /15:30/);
  assert.match(formatWhen(Date.UTC(2026, 11, 6, 10, 0), { ZYQENTRA_TIMEZONE: 'UTC' }), /10:00/);
  assert.match(formatWhen(Date.UTC(2026, 11, 6, 10, 0), { ZYQENTRA_TIMEZONE: 'Not/AZone' }), /15:30/);
});

test('publishing now sends every carousel file, saves results and releases the post', async () => {
  const post = samplePost({ more: [{ file: `${ID}-2.png`, kind: 'image', mimeType: 'image/png', bytes: 4 }] });
  const dir = tempContent(post);
  const publisher = fakePublisher();
  const result = await publishPost({ dir, id: ID, platforms: ['facebook', 'instagram'], captions: { facebook: 'FB text' }, publisher, now: () => NOW });
  assert.deepEqual(result, { ok: true, message: 'Published on Facebook, Instagram.' });
  assert.deepEqual(publisher.runs, [{ id: ID, platforms: ['facebook', 'instagram'], media: `${ID}.png`, more: [`${ID}-2.png`], hasBytes: true }]);
  const saved = readPost(dir, ID);
  assert.deepEqual([saved.status, saved.captions.facebook, saved.review.decision, saved.results.instagram.status], ['published', 'FB text', 'approved', 'published']);
  // Published posts cannot be published again.
  assert.match((await publishPost({ dir, id: ID, platforms: ['facebook'], publisher, now: () => NOW })).message, /published; it cannot be published/);
  assert.equal(publisher.runs.length, 1);
});

test('one platform failing leaves the post "partly published" so the rest can be retried', async () => {
  const dir = tempContent();
  const publisher = fakePublisher((platform) => (platform === 'instagram' ? { status: 'failed', error: 'container expired' } : { status: 'published', id: '1' }));
  const result = await publishPost({ dir, id: ID, platforms: ['facebook', 'instagram'], publisher, now: () => NOW });
  assert.deepEqual(result, { ok: false, message: 'Not published on Instagram: container expired' });
  assert.equal(readPost(dir, ID).status, 'partial');
  assert.deepEqual(scheduledPlatforms(readPost(dir, ID)), ['instagram']);

  const retry = await publishPost({ dir, id: ID, platforms: ['instagram'], publisher: fakePublisher(), now: () => NOW });
  assert.equal(retry.ok, true);
  assert.equal(readPost(dir, ID).status, 'published');
});

test('a missing media file fails the post instead of leaving it stuck in "publishing"', async () => {
  const dir = tempContent(samplePost({ media: null }));
  writePost(dir, samplePost());
  const result = await publishPost({ dir, id: ID, platforms: ['facebook'], publisher: fakePublisher(), now: () => NOW });
  assert.equal(result.ok, false);
  assert.match(result.message, /ENOENT|no such file/);
  assert.equal(readPost(dir, ID).status, 'failed');
});

test('scheduling approves a post for later; the background pass publishes it once when due', async () => {
  const dir = tempContent();
  const at = NOW + 3_600_000;
  const scheduled = schedulePost({ dir, id: ID, platforms: ['facebook'], captions: {}, publishAt: at, now: () => NOW });
  assert.equal(scheduled.ok, true);
  assert.match(scheduled.message, /Scheduled for .* on Facebook\./);
  let post = readPost(dir, ID);
  assert.deepEqual([post.status, post.publishAt, post.scheduled, post.review.decision], ['approved', at, ['facebook'], 'approved']);
  assert.deepEqual(duePosts([post], NOW), []);
  assert.deepEqual(duePosts([post], at).length, 1);

  const publisher = fakePublisher();
  assert.deepEqual(await publishDuePosts({ dir, publisher, now: () => NOW }), { published: 0, errors: [] });
  assert.deepEqual(await publishDuePosts({ dir, publisher, now: () => at + 1 }), { published: 1, errors: [] });
  assert.deepEqual(await publishDuePosts({ dir, publisher, now: () => at + 60_000 }), { published: 0, errors: [] });
  assert.deepEqual(publisher.runs.map((run) => run.platforms), [['facebook']]);
  post = readPost(dir, ID);
  // Only Facebook was approved, so Instagram is still open and nothing is scheduled any more.
  assert.deepEqual([post.status, post.publishAt, post.scheduled, post.results.instagram], ['published', undefined, undefined, undefined]);
});

test('a scheduled post that fails is reported and waits for a person; a cancelled one is never sent', async () => {
  const dir = tempContent();
  schedulePost({ dir, id: ID, platforms: ['facebook', 'instagram'], publishAt: NOW + 1000, now: () => NOW });
  const failing = fakePublisher(() => ({ status: 'failed', error: 'token expired' }));
  const report = await publishDuePosts({ dir, publisher: failing, now: () => NOW + 2000 });
  assert.equal(report.published, 0);
  assert.match(report.errors[0], /token expired/);
  assert.equal(readPost(dir, ID).status, 'failed');
  assert.deepEqual(await publishDuePosts({ dir, publisher: failing, now: () => NOW + 60_000 }), { published: 0, errors: [] });
  assert.equal(failing.runs.length, 1);

  const other = tempContent();
  schedulePost({ dir: other, id: ID, platforms: ['facebook'], publishAt: NOW + 1000, now: () => NOW });
  assert.equal(unschedulePost({ dir: other, id: ID, now: () => NOW }).ok, true);
  const post = readPost(other, ID);
  assert.deepEqual([post.status, post.publishAt, post.scheduled, post.review], ['pending', undefined, undefined, undefined]);
  const publisher = fakePublisher();
  await publishDuePosts({ dir: other, publisher, now: () => NOW + 5000 });
  assert.equal(publisher.runs.length, 0);
  assert.match(unschedulePost({ dir: other, id: ID, now: () => NOW }).message, /not scheduled/);
});

test('a Facebook reel uploads through the resumable endpoint and is published with its caption', async () => {
  const { fetchImpl, calls } = fakeFetch((url, init) => {
    if (url.endsWith('/12345/video_reels') && new URLSearchParams(init.body).get('upload_phase') === 'start') return [200, { video_id: '777', upload_url: 'https://rupload.facebook.com/video-upload/v25.0/777' }];
    if (url.startsWith('https://rupload.facebook.com/')) return [200, { success: true }];
    if (url.endsWith('/12345/video_reels')) return [200, { success: true }];
    return [404, { error: { message: `unexpected ${url}` } }];
  });
  const publisher = createPublisher({ settings: publishSettings({ META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: '12345' }), fetchImpl, sleep: noSleep });
  const media = { file: `${ID}.mp4`, kind: 'video', mimeType: 'video/mp4', bytes: Buffer.from('video') };
  const results = await publisher.publish(samplePost({ format: 'reel' }), ['facebook'], media, () => 5);
  assert.deepEqual(results.facebook, { status: 'published', id: '777', url: 'https://www.facebook.com/reel/777', at: 5 });
  assert.deepEqual([calls[1].headers.offset, calls[1].headers.file_size], ['0', '5']);
  const finish = new URLSearchParams(calls[2].body);
  assert.deepEqual([finish.get('upload_phase'), finish.get('video_id'), finish.get('video_state'), finish.get('description')], ['finish', '777', 'PUBLISHED', 'Billing in 3 clicks. #ZyoraERP']);
  assert.equal(calls.some((call) => call.url.includes('tok')), false);

  const image = { file: `${ID}.png`, kind: 'image', mimeType: 'image/png', bytes: Buffer.from('png') };
  assert.match((await publisher.publish(samplePost({ format: 'reel' }), ['facebook'], image)).facebook.error, /needs a video/);

  const odd = fakeFetch(() => [200, { video_id: '777', upload_url: 'https://uploads.example.com/777' }]);
  const refused = createPublisher({ settings: publishSettings({ META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: '12345' }), fetchImpl: odd.fetchImpl, sleep: noSleep });
  assert.match((await refused.publish(samplePost({ format: 'reel' }), ['facebook'], media)).facebook.error, /unexpected upload host/);
  assert.equal(odd.calls.length, 1);
});

test('a Facebook carousel uploads each photo unpublished, then makes one post', async () => {
  let photo = 100;
  const { fetchImpl, calls } = fakeFetch((url) => {
    if (url.endsWith('/12345/photos')) return [200, { id: String(++photo) }];
    if (url.endsWith('/12345/feed')) return [200, { id: '12345_9' }];
    return [404, { error: { message: `unexpected ${url}` } }];
  });
  const publisher = createPublisher({ settings: publishSettings({ META_PAGE_ACCESS_TOKEN: 'tok', META_PAGE_ID: '12345' }), fetchImpl, sleep: noSleep });
  const file = (name) => ({ file: name, kind: 'image', mimeType: 'image/png', bytes: Buffer.from('png') });
  const more = [file(`${ID}-2.png`), file(`${ID}-3.png`)];
  const post = samplePost({ more: more.map(({ bytes: _bytes, ...rest }) => rest) });
  const results = await publisher.publish(post, ['facebook'], file(`${ID}.png`), () => 5, more);
  assert.deepEqual(results.facebook, { status: 'published', id: '12345_9', url: 'https://www.facebook.com/12345_9', at: 5 });
  assert.equal(calls.filter((call) => call.url.endsWith('/photos')).length, 3);
  assert.equal(calls.filter((call) => call.url.endsWith('/photos')).every((call) => call.body.get('published') === 'false'), true);
  const feed = new URLSearchParams(calls[calls.length - 1].body);
  assert.deepEqual([0, 1, 2].map((index) => JSON.parse(feed.get(`attached_media[${index}]`)).media_fbid), ['101', '102', '103']);
});
