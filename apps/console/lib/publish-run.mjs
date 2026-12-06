// What happens after the owner approves a post: publish it now, or keep it for a later time
// and let the background pass publish it then. Kept free of Next.js so it is tested directly;
// the server actions add the session check and call these.
import { readFileSync } from 'node:fs';
import { PLATFORM_LABELS, claimPost, duePosts, formatWhen, listPosts, mediaPath, postMedia, readPost, summarizeResults, writePost } from './content.mjs';
import { createPublisher, publishSettings } from './publish.mjs';

const message = (error) => (error instanceof Error ? error.message : String(error));
const names = (platforms) => platforms.map((platform) => PLATFORM_LABELS[platform] ?? platform).join(', ');

function readMedia(dir, post) {
  return postMedia(post).map((media) => ({ ...media, bytes: readFileSync(mediaPath(dir, media.file)) }));
}

/**
 * Publish one post to the given platforms. The post is held by a lock file for the whole run,
 * so a second click, a second tab or the background pass can never publish it twice.
 */
export async function publishPost({ dir, id, platforms, captions, publisher, now = Date.now }) {
  let claim;
  try {
    claim = claimPost(dir, id, now());
    const startedAt = now();
    const { publishAt: _publishAt, scheduled: _scheduled, ...rest } = claim.post;
    const post = {
      ...rest,
      captions: captions ?? rest.captions,
      status: 'publishing',
      updatedAt: startedAt,
      review: { ...rest.review, decision: 'approved', at: rest.review?.decision === 'approved' ? rest.review.at : startedAt },
    };
    writePost(dir, post);

    let results = { ...post.results };
    try {
      const [media = null, ...more] = readMedia(dir, post);
      results = { ...results, ...(await publisher.publish(post, platforms, media, now, more)) };
    } catch (error) {
      // A missing media file or similar: nothing was sent, record why on every platform.
      for (const platform of platforms) results[platform] = { status: 'failed', error: message(error), at: now() };
    }
    const attempted = post.platforms.filter((platform) => results[platform]);
    const status = summarizeResults(attempted, results);
    writePost(dir, { ...post, results, status, updatedAt: now() });
    const failed = platforms.filter((platform) => results[platform]?.status === 'failed');
    return failed.length === 0
      ? { ok: true, message: `Published on ${names(platforms)}.` }
      : { ok: false, message: `Not published on ${names(failed)}: ${failed.map((platform) => results[platform].error).join(' / ')}` };
  } catch (error) {
    return { ok: false, message: message(error) };
  } finally {
    claim?.release();
  }
}

/** Approve a post for a later time. The background pass publishes it when the time comes. */
export function schedulePost({ dir, id, platforms, captions, publishAt, now = Date.now }) {
  let claim;
  try {
    claim = claimPost(dir, id, now());
    const at = now();
    writePost(dir, {
      ...claim.post,
      captions: captions ?? claim.post.captions,
      status: 'approved',
      publishAt,
      scheduled: platforms,
      updatedAt: at,
      review: { decision: 'approved', at },
    });
    return { ok: true, message: `Scheduled for ${formatWhen(publishAt)} on ${names(platforms)}.` };
  } catch (error) {
    return { ok: false, message: message(error) };
  } finally {
    claim?.release();
  }
}

/** Take a scheduled post back to "waiting for you". */
export function unschedulePost({ dir, id, now = Date.now }) {
  let claim;
  try {
    claim = claimPost(dir, id, now());
    if (claim.post.status !== 'approved') return { ok: false, message: `This post is ${claim.post.status}; it is not scheduled.` };
    const { publishAt: _publishAt, scheduled: _scheduled, review: _review, ...rest } = claim.post;
    writePost(dir, { ...rest, status: 'pending', updatedAt: now() });
    return { ok: true, message: 'Schedule cancelled. The post is waiting for you again.' };
  } catch (error) {
    return { ok: false, message: message(error) };
  } finally {
    claim?.release();
  }
}

/** Which platforms a scheduled post still has to go to. */
export function scheduledPlatforms(post) {
  const wanted = Array.isArray(post.scheduled) && post.scheduled.length > 0 ? post.scheduled : post.platforms;
  return wanted.filter((platform) => post.platforms.includes(platform) && post.results?.[platform]?.status !== 'published');
}

/** Publish every approved post whose time has come. Called by the background pass. */
export async function publishDuePosts({ dir, env = process.env, fetchImpl = fetch, toJpeg, now = Date.now, publisher } = {}) {
  const report = { published: 0, errors: [] };
  let due = [];
  try {
    due = duePosts(listPosts(dir), now());
  } catch (error) {
    report.errors.push(`posts: ${message(error)}`);
    return report;
  }
  if (due.length === 0) return report;
  const run = publisher ?? createPublisher({ settings: publishSettings(env), fetchImpl, toJpeg });
  // Oldest planned time first, one at a time: the platforms rate-limit bursts.
  for (const post of due.sort((a, b) => a.publishAt - b.publishAt)) {
    try {
      const platforms = scheduledPlatforms(readPost(dir, post.id));
      if (platforms.length === 0) continue;
      const result = await publishPost({ dir, id: post.id, platforms, publisher: run, now });
      if (result.ok) report.published += 1;
      else if (!/already being published/.test(result.message)) report.errors.push(`post ${post.id}: ${result.message}`);
    } catch (error) {
      report.errors.push(`post ${post.id}: ${message(error)}`);
    }
  }
  return report;
}
