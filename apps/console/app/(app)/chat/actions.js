'use server';

import { randomUUID } from 'node:crypto';
import { requireSession } from '../../../lib/auth.mjs';
import { parseChatMessage } from '../../../lib/chat.mjs';
import { callGateway } from '../../../lib/gateway.mjs';
import { loadChat } from '../../../lib/team-data.mjs';
import { TEAM_IDS, mainSessionKey } from '../../../lib/team.mjs';

function failure(error) {
  return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong.' };
}

export async function sendChat(agentId, text) {
  try {
    await requireSession();
    if (!TEAM_IDS.includes(agentId)) return { ok: false, message: 'Unknown agent.' };
    const parsed = parseChatMessage(text);
    if (parsed.error) return { ok: false, message: parsed.error };
    await callGateway('chat.send', {
      sessionKey: mainSessionKey(agentId),
      agentId,
      message: parsed.text,
      idempotencyKey: randomUUID(),
    });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function refreshChat(agentId) {
  try {
    await requireSession();
    if (!TEAM_IDS.includes(agentId)) return { ok: false, message: 'Unknown agent.' };
    return { ok: true, ...(await loadChat(agentId)) };
  } catch (error) {
    return failure(error);
  }
}
