'use server';

import { isSignedIn } from '../../lib/auth.mjs';
import { contentDir, listPosts } from '../../lib/content.mjs';
import { callGateway } from '../../lib/gateway.mjs';
import { TEAM, mainSessionKey } from '../../lib/team.mjs';

/** What the sidebar shows: gateway health, who is working, posts waiting for approval. */
export async function shellStatus() {
  if (!(await isSignedIn())) return null;
  let pending = 0;
  try {
    pending = listPosts(contentDir()).filter((post) => post.status === 'pending' || post.status === 'approved').length;
  } catch {
    pending = 0;
  }
  try {
    await callGateway('health', {});
  } catch {
    return { gatewayOk: false, busy: {}, pending };
  }
  const busy = {};
  await Promise.all(
    TEAM.map(async (agent) => {
      try {
        const history = await callGateway('chat.history', { sessionKey: mainSessionKey(agent.id), agentId: agent.id, limit: 1 });
        busy[agent.id] = Boolean(history.sessionInfo?.hasActiveRun);
      } catch {
        busy[agent.id] = false;
      }
    }),
  );
  return { gatewayOk: true, busy, pending };
}
