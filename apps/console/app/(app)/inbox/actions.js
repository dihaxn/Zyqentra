'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '../../../lib/auth.mjs';
import { contentDir } from '../../../lib/content.mjs';
import { createSender, inboxSettings, markHandled } from '../../../lib/inbox.mjs';
import { sendReply } from '../../../lib/inbox-run.mjs';

function failure(error) {
  return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong.' };
}

/** Send the reply the owner approved (the agent's draft, edited or not, or their own words). */
export async function sendInboxReply(_previous, form) {
  try {
    await requireSession();
    const replyTo = String(form.get('replyTo') ?? '');
    const result = await sendReply({
      dir: contentDir(),
      id: String(form.get('id') ?? ''),
      text: form.get('text'),
      sender: createSender({ settings: inboxSettings() }),
      by: 'human',
      expectReplyTo: replyTo || undefined,
    });
    revalidatePath('/inbox');
    return result;
  } catch (error) {
    return failure(error);
  }
}

/** No reply needed, or it was answered by phone or in the app. */
export async function markConversationHandled(_previous, form) {
  try {
    await requireSession();
    markHandled(contentDir(), String(form.get('id') ?? ''));
    revalidatePath('/inbox');
    return { ok: true, message: 'Marked as handled.' };
  } catch (error) {
    return failure(error);
  }
}
