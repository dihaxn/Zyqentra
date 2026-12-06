'use server';

import { readFileSync } from 'node:fs';
import { revalidatePath } from 'next/cache';
import { requireSession } from '../../../lib/auth.mjs';
import {
  claimPost,
  contentDir,
  mediaPath,
  parseApproval,
  readPost,
  summarizeResults,
  writePost,
} from '../../../lib/content.mjs';
import { createPublisher, publishSettings } from '../../../lib/publish.mjs';

function failure(error) {
  return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong.' };
}

async function toJpeg(bytes) {
  const { default: sharp } = await import('sharp');
  return sharp(bytes).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}

export async function approveAndPublish(_previous, form) {
  let claim;
  try {
    await requireSession();
    const dir = contentDir();
    const id = String(form.get('id') ?? '');
    const current = readPost(dir, id);
    const approval = parseApproval(current, form);
    if (approval.error) return { ok: false, message: approval.error };

    claim = claimPost(dir, id);
    const now = Date.now();
    const post = { ...claim.post, captions: approval.captions, status: 'publishing', updatedAt: now, review: { decision: 'approved', at: now } };
    writePost(dir, post);

    const media = post.media ? { ...post.media, bytes: readFileSync(mediaPath(dir, post.media.file)) } : null;
    const publisher = createPublisher({ settings: publishSettings(), toJpeg });
    const results = { ...post.results, ...(await publisher.publish(post, approval.platforms, media)) };
    const attempted = post.platforms.filter((platform) => results[platform]);
    const status = summarizeResults(attempted, results);
    writePost(dir, { ...post, results, status, updatedAt: Date.now() });
    revalidatePath('/content');
    const failed = approval.platforms.filter((platform) => results[platform]?.status === 'failed');
    return failed.length === 0
      ? { ok: true, message: `Published on ${approval.platforms.join(', ')}.` }
      : { ok: false, message: `Not published on ${failed.join(', ')}: ${failed.map((platform) => results[platform].error).join(' / ')}` };
  } catch (error) {
    return failure(error);
  } finally {
    claim?.release();
  }
}

export async function rejectPost(_previous, form) {
  try {
    await requireSession();
    const dir = contentDir();
    const post = readPost(dir, String(form.get('id') ?? ''));
    if (!['pending', 'approved', 'failed', 'partial'].includes(post.status)) {
      return { ok: false, message: `This post is ${post.status}.` };
    }
    const note = String(form.get('note') ?? '').trim().slice(0, 1000);
    const now = Date.now();
    writePost(dir, { ...post, status: 'rejected', updatedAt: now, review: { decision: 'rejected', at: now, ...(note ? { note } : {}) } });
    revalidatePath('/content');
    return { ok: true, message: note ? 'Rejected. The marketer will see your note.' : 'Rejected.' };
  } catch (error) {
    return failure(error);
  }
}
