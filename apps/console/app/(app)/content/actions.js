'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '../../../lib/auth.mjs';
import { contentDir, parseApproval, readPost, writePost } from '../../../lib/content.mjs';
import { createPublisher, publishSettings } from '../../../lib/publish.mjs';
import { publishPost, schedulePost, scheduledPlatforms, unschedulePost } from '../../../lib/publish-run.mjs';

function failure(error) {
  return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong.' };
}

async function toJpeg(bytes) {
  const { default: sharp } = await import('sharp');
  return sharp(bytes).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}

const publisher = () => createPublisher({ settings: publishSettings(), toJpeg });

/** Approve a post: publish it now, or keep it for the chosen time. */
export async function approveAndPublish(_previous, form) {
  try {
    await requireSession();
    const dir = contentDir();
    const id = String(form.get('id') ?? '');
    const approval = parseApproval(readPost(dir, id), form);
    if (approval.error) return { ok: false, message: approval.error };
    const result = approval.publishAt
      ? schedulePost({ dir, id, platforms: approval.platforms, captions: approval.captions, publishAt: approval.publishAt })
      : await publishPost({ dir, id, platforms: approval.platforms, captions: approval.captions, publisher: publisher() });
    revalidatePath('/content');
    return result;
  } catch (error) {
    return failure(error);
  }
}

/** Publish a scheduled post right away instead of waiting for its time. */
export async function publishNow(_previous, form) {
  try {
    await requireSession();
    const dir = contentDir();
    const id = String(form.get('id') ?? '');
    const platforms = scheduledPlatforms(readPost(dir, id));
    if (platforms.length === 0) return { ok: false, message: 'There is nothing left to publish for this post.' };
    const result = await publishPost({ dir, id, platforms, publisher: publisher() });
    revalidatePath('/content');
    return result;
  } catch (error) {
    return failure(error);
  }
}

export async function cancelSchedule(_previous, form) {
  try {
    await requireSession();
    const result = unschedulePost({ dir: contentDir(), id: String(form.get('id') ?? '') });
    revalidatePath('/content');
    return result;
  } catch (error) {
    return failure(error);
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
    const { publishAt: _publishAt, scheduled: _scheduled, ...rest } = post;
    writePost(dir, { ...rest, status: 'rejected', updatedAt: now, review: { decision: 'rejected', at: now, ...(note ? { note } : {}) } });
    revalidatePath('/content');
    return { ok: true, message: note ? 'Rejected. The marketer will see your note.' : 'Rejected.' };
  } catch (error) {
    return failure(error);
  }
}
