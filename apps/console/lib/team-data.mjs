import 'server-only';
import { busyAgents, describeSession, groupActivity } from './activity.mjs';
import { chatItems } from './chat.mjs';
import { callGateway, listAllCards } from './gateway.mjs';
import { TEAM, mainSessionKey } from './team.mjs';

// How far back the Activity page and the presence dots look.
export const ACTIVITY_WINDOW_MINUTES = 24 * 60;
// Sessions whose transcript the Activity page reads for the task and latest reply.
const DETAILED_SESSIONS = 16;

/** One agent's main chat: display items plus run state. A never-used agent has no session yet. */
export async function loadChat(agentId, limit = 60) {
  try {
    const history = await callGateway('chat.history', { sessionKey: mainSessionKey(agentId), agentId, limit });
    return {
      items: chatItems(history.messages),
      busy: Boolean(history.sessionInfo?.hasActiveRun),
      info: history.sessionInfo ?? null,
    };
  } catch (error) {
    if (/unknown session/i.test(error instanceof Error ? error.message : '')) return { items: [], busy: false, info: null };
    throw error;
  }
}

/** The team's sessions with recent activity, straight from the Gateway. */
export async function listTeamSessions() {
  const result = await callGateway('sessions.list', { limit: 100, activeMinutes: ACTIVITY_WINDOW_MINUTES, excludeDock: true });
  return result.sessions ?? [];
}

/** Which agents are running anything right now, in any of their sessions. */
export async function loadBusy() {
  return busyAgents(await listTeamSessions());
}

/** What every agent is doing and has done today: its sessions, each with its task and latest reply. */
export async function loadActivity() {
  const agents = groupActivity(await listTeamSessions());
  const newest = agents
    .flatMap((agent) => agent.sessions)
    .sort((a, b) => Number(b.state === 'working') - Number(a.state === 'working') || b.lastAt - a.lastAt)
    .slice(0, DETAILED_SESSIONS);
  const details = new Map(
    await Promise.all(
      newest.map(async (session) => {
        try {
          const history = await callGateway('chat.history', { sessionKey: session.key, agentId: session.agentId, limit: 40 });
          return [session.key, describeSession(chatItems(history.messages), session.origin.kind)];
        } catch {
          return [session.key, null];
        }
      }),
    ),
  );
  return agents.map((agent) => ({
    ...agent,
    sessions: agent.sessions.map((session) => ({ ...session, detail: details.get(session.key) ?? null })),
  }));
}

export async function loadTeam() {
  const [{ cards }, roster, chats, busy] = await Promise.all([
    listAllCards(),
    callGateway('agents.list', {}),
    Promise.all(TEAM.map((agent) => loadChat(agent.id, 8).catch(() => ({ items: [], busy: false, info: null, failed: true })))),
    loadBusy().catch(() => ({})),
  ]);
  const configured = new Set((roster.agents ?? []).map((agent) => agent.id));
  return TEAM.map((agent, index) => {
    const chat = chats[index];
    const open = cards.filter((card) => card.agentId === agent.id && card.status !== 'done' && !card.metadata?.archivedAt);
    const last = [...chat.items].reverse().find((item) => item.kind === 'agent' || item.kind === 'user');
    return {
      ...agent,
      configured: configured.has(agent.id),
      busy: chat.busy || Boolean(busy[agent.id]),
      cards: open,
      last: last ?? null,
      costUsd: Number.isFinite(chat.info?.estimatedCostUsd) ? chat.info.estimatedCostUsd : null,
      tokens: Number.isFinite(chat.info?.totalTokens) ? chat.info.totalTokens : null,
      model: chat.info?.model ?? null,
    };
  });
}
