'use server';

import { requireSession } from '../../../lib/auth.mjs';
import { loadActivity } from '../../../lib/team-data.mjs';

export async function refreshActivity() {
  try {
    await requireSession();
    return { ok: true, agents: await loadActivity(), now: Date.now() };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong.' };
  }
}
