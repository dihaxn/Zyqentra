import 'server-only';
import { chatItems } from './chat.mjs';
import { callGateway, listAllCards } from './gateway.mjs';
import { TEAM, mainSessionKey } from './team.mjs';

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

export async function loadTeam() {
  const [{ cards }, roster, chats] = await Promise.all([
    listAllCards(),
    callGateway('agents.list', {}),
    Promise.all(TEAM.map((agent) => loadChat(agent.id, 8).catch(() => ({ items: [], busy: false, info: null, failed: true })))),
  ]);
  const configured = new Set((roster.agents ?? []).map((agent) => agent.id));
  return TEAM.map((agent, index) => {
    const chat = chats[index];
    const open = cards.filter((card) => card.agentId === agent.id && card.status !== 'done' && !card.metadata?.archivedAt);
    const last = [...chat.items].reverse().find((item) => item.kind === 'agent' || item.kind === 'user');
    return {
      ...agent,
      configured: configured.has(agent.id),
      busy: chat.busy,
      cards: open,
      last: last ?? null,
      costUsd: Number.isFinite(chat.info?.estimatedCostUsd) ? chat.info.estimatedCostUsd : null,
      tokens: Number.isFinite(chat.info?.totalTokens) ? chat.info.totalTokens : null,
      model: chat.info?.model ?? null,
    };
  });
}
