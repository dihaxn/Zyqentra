'use server';

import { isSignedIn } from '../../lib/auth.mjs';
import { listProposals } from '../../lib/ads.mjs';
import { contentDir, listPosts } from '../../lib/content.mjs';
import { waitingCount } from '../../lib/inbox.mjs';
import { callGateway } from '../../lib/gateway.mjs';
import { TEAM, mainSessionKey } from '../../lib/team.mjs';

function count(read) {
  try {
    return read();
  } catch {
    return 0;
  }
}

/** What the sidebar shows: gateway health, who is working, and what is waiting for the owner. */
export async function shellStatus() {
  if (!(await isSignedIn())) return null;
  const dir = contentDir();
  // Scheduled posts are already approved; only undecided ones count.
  const pending = count(() => listPosts(dir).filter((post) => post.status === 'pending' || (post.status === 'approved' && !Number.isFinite(post.publishAt))).length);
  const ads = count(() => listProposals(dir).filter((proposal) => proposal.status === 'pending').length);
  const inbox = count(() => waitingCount(dir));
  try {
    await callGateway('health', {});
  } catch {
    return { gatewayOk: false, busy: {}, pending, ads, inbox };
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
  return { gatewayOk: true, busy, pending, ads, inbox };
}
