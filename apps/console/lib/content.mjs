// The social content queue on disk, shared with the Gateway's zyqentra-social plugin.
// Format: <dir>/posts/<id>.json (version 1) and <dir>/media/<id>.<ext>. Agents only create
// `pending` posts; every other status change happens here, after a signed-in human acts.
import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const PLATFORMS = ['facebook', 'instagram', 'tiktok'];
export const PLATFORM_LABELS = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' };
export const POST_ID = /^\d{8}-[0-9a-f]{10}$/;
// The first media file is <id>.<ext>; further carousel images are <id>-2.<ext> to <id>-10.<ext>.
export const MEDIA_FILE = /^(\d{8}-[0-9a-f]{10})(?:-([2-9]|10))?\.(jpg|png|webp|mp4|mov)$/;
export const FORMAT_LABELS = { post: 'Post', reel: 'Reel', story: 'Story', carousel: 'Carousel' };
export const MEDIA_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime' };
// A post can be (re)published from these states; "publishing" is held by one request at a time.
export const PUBLISHABLE = new Set(['pending', 'approved', 'failed', 'partial']);
export const MAX_CAPTION = 2200;

/** Times shown to the owner use the business's time zone, not the server's (Docker runs in UTC). */
export function formatWhen(ms, env = process.env) {
  const options = { dateStyle: 'medium', timeStyle: 'short', timeZone: env.ZYQENTRA_TIMEZONE || 'Asia/Colombo' };
  try {
    return new Date(ms).toLocaleString('en-GB', options);
  } catch {
    return new Date(ms).toLocaleString('en-GB', { ...options, timeZone: 'Asia/Colombo' });
  }
}

export function contentDir() {
  return process.env.ZYQENTRA_CONTENT_DIR || path.resolve(process.cwd(), '..', '..', '.zyqentra-data', 'content');
}

function postsDir(dir) {
  return path.join(dir, 'posts');
}

export function mediaPath(dir, file) {
  if (!MEDIA_FILE.test(file)) throw new Error('Unknown media file.');
  return path.join(dir, 'media', file);
}

function writeAtomic(file, data) {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export function readPost(dir, id) {
  if (!POST_ID.test(id)) throw new Error('Unknown post.');
  const post = JSON.parse(readFileSync(path.join(postsDir(dir), `${id}.json`), 'utf8'));
  if (post?.v !== 1 || post.id !== id) throw new Error('Unreadable post.');
  return post;
}

export function writePost(dir, post) {
  writeAtomic(path.join(postsDir(dir), `${post.id}.json`), `${JSON.stringify(post, null, 2)}\n`);
}

export function listPosts(dir) {
  let files = [];
  try {
    files = readdirSync(postsDir(dir)).filter((file) => file.endsWith('.json'));
  } catch {
    return [];
  }
  const posts = [];
  for (const file of files) {
    const id = file.slice(0, -5);
    if (!POST_ID.test(id)) continue;
    try {
      posts.push(readPost(dir, id));
    } catch {
      // A half-written or foreign file: skip it.
    }
  }
  return posts.sort((a, b) => b.createdAt - a.createdAt);
}

export function groupPosts(posts) {
  return {
    review: posts.filter((post) => post.status === 'pending' || post.status === 'approved'),
    attention: posts.filter((post) => post.status === 'failed' || post.status === 'partial' || post.status === 'publishing'),
    done: posts.filter((post) => post.status === 'published' || post.status === 'rejected'),
  };
}

/** post, reel, story or carousel. */
export function postFormat(post) {
  if (Array.isArray(post.more) && post.more.length > 0) return 'carousel';
  return ['reel', 'story'].includes(post.format) ? post.format : 'post';
}

/** Every media file of a post, the first one first. */
export function postMedia(post) {
  return post.media ? [post.media, ...(Array.isArray(post.more) ? post.more : [])] : [];
}

/** Approved posts whose planned time has come. */
export function duePosts(posts, now) {
  return posts.filter((post) => post.status === 'approved' && Number.isFinite(post.publishAt) && post.publishAt <= now);
}

/** The caption actually sent to one platform. */
export function captionFor(post, platform) {
  return (post.captions?.[platform] ?? post.caption ?? '').trim();
}

/**
 * Validate the review form: which platforms to publish to now (default all of the post's
 * platforms that have not been published yet) and any caption edits.
 */
export function parseApproval(post, form, now = Date.now()) {
  const chosen = PLATFORMS.filter((platform) => form.get(`platform-${platform}`) === 'on');
  if (chosen.length === 0) return { error: 'Pick at least one platform.' };
  for (const platform of chosen) {
    if (!post.platforms.includes(platform)) return { error: `This post was not made for ${PLATFORM_LABELS[platform]}.` };
    if (post.results?.[platform]?.status === 'published') return { error: `Already published on ${PLATFORM_LABELS[platform]}.` };
  }
  const captions = { ...post.captions };
  for (const platform of post.platforms) {
    const value = form.get(`caption-${platform}`);
    if (typeof value !== 'string') continue;
    const text = value.trim();
    if (text === '') return { error: `The ${PLATFORM_LABELS[platform]} caption is empty.` };
    if (text.length > MAX_CAPTION) return { error: `The ${PLATFORM_LABELS[platform]} caption is longer than ${MAX_CAPTION} characters.` };
    if (text !== post.caption) captions[platform] = text;
    else delete captions[platform];
  }
  // "Publish at" is optional: empty means now. The browser sends an ISO time, so time zones cannot drift.
  const when = form.get('publishAt');
  if (typeof when === 'string' && when.trim() !== '') {
    const publishAt = new Date(when).getTime();
    if (Number.isNaN(publishAt)) return { error: 'The publish time is not a valid date.' };
    if (publishAt < now - 60_000) return { error: 'The publish time is in the past.' };
    if (publishAt > now + 60 * 86_400_000) return { error: 'Schedule at most 60 days ahead.' };
    if (publishAt > now + 60_000) return { platforms: chosen, captions, publishAt };
  }
  return { platforms: chosen, captions };
}

/**
 * Hold a post for one publish run. The lock file is created exclusively, so two clicks
 * (or two browser tabs) can never publish the same post twice.
 */
export function claimPost(dir, id, now = Date.now()) {
  const lock = path.join(postsDir(dir), `${id}.lock`);
  let handle;
  try {
    handle = openSync(lock, 'wx');
  } catch {
    // A lock older than 15 minutes is left over from a crash: take it over.
    try {
      if (now - statSync(lock).mtimeMs < 15 * 60_000) throw new Error('This post is already being published.');
      rmSync(lock, { force: true });
      handle = openSync(lock, 'wx');
    } catch (error) {
      throw error instanceof Error && /already/.test(error.message) ? error : new Error('This post is already being published.');
    }
  }
  closeSync(handle);
  try {
    const post = readPost(dir, id);
    if (!PUBLISHABLE.has(post.status)) throw new Error(`This post is ${post.status}; it cannot be published.`);
    return { post, release: () => rmSync(lock, { force: true }) };
  } catch (error) {
    rmSync(lock, { force: true });
    throw error;
  }
}

/** Overall status from per-platform results. */
export function summarizeResults(platforms, results) {
  const states = platforms.map((platform) => results?.[platform]?.status);
  if (states.every((state) => state === 'published')) return 'published';
  if (states.some((state) => state === 'published')) return 'partial';
  return 'failed';
}

export function ensureContentDirs(dir) {
  mkdirSync(path.join(dir, 'posts'), { recursive: true });
  mkdirSync(path.join(dir, 'media'), { recursive: true });
}
