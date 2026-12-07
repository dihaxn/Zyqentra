// What each agent is doing: its sessions from the Gateway's sessions.list, shaped for the
// Activity page and the sidebar (pure, tested). A task the Lead hands over runs in the
// teammate's own chat; helper runs, scheduled runs and customer conversations get sessions of
// their own, so the main chat alone does not show everything an agent is doing.
import { TEAM, TEAM_IDS, teamMember } from './team.mjs';

const SESSION_KEY = /^agent:([a-z]+):[A-Za-z0-9._:-]{1,160}$/;

/** The team agent a session key belongs to, or null for anything else. */
export function sessionAgent(key) {
  const match = typeof key === 'string' ? SESSION_KEY.exec(key) : null;
  return match && TEAM_IDS.includes(match[1]) ? match[1] : null;
}

/** Where a session came from, in the owner's words. */
export function sessionOrigin(row) {
  if (row?.isMain) return { kind: 'chat', label: row.createdVia === 'cron' ? 'Own chat and schedule' : 'Own chat' };
  const parent = sessionAgent(row?.spawnedBy ?? row?.parentSessionKey);
  if (row?.classification === 'subagent' || row?.createdVia === 'spawn') {
    const from = teamMember(parent);
    return { kind: 'handoff', label: from && parent !== sessionAgent(row?.key) ? `Task from ${from.name}` : 'Helper task' };
  }
  if (row?.createdVia === 'cron') return { kind: 'schedule', label: 'Scheduled run' };
  return { kind: 'other', label: 'Conversation' };
}

/** working, failed, stopped, done or idle (never ran). */
export function sessionState(row) {
  if (row?.hasActiveRun) return 'working';
  if (row?.status === 'failed') return 'failed';
  if (['aborted', 'killed', 'timeout', 'cancelled'].includes(row?.status) || row?.abortedLastRun) return 'stopped';
  if (row?.status === 'done' || Number.isFinite(row?.endedAt)) return 'done';
  return 'idle';
}

export const STATE_LABELS = { working: 'Working now', failed: 'Failed', stopped: 'Stopped', done: 'Finished', idle: 'Not started' };

function lastAt(row) {
  return [row.lastActivityAt, row.endedAt, row.startedAt, row.updatedAt].find((value) => Number.isFinite(value)) ?? 0;
}

function bySession(a, b) {
  return Number(b.state === 'working') - Number(a.state === 'working') || b.lastAt - a.lastAt;
}

/** One sessions.list row as the page shows it, or null when it is not one of the team's. */
export function activitySession(row) {
  const agentId = sessionAgent(row?.key);
  if (!agentId || (row.agentId && row.agentId !== agentId) || row.archived) return null;
  return {
    key: row.key,
    agentId,
    origin: sessionOrigin(row),
    state: sessionState(row),
    startedAt: Number.isFinite(row.startedAt) ? row.startedAt : null,
    lastAt: lastAt(row),
    tokens: Number.isFinite(row.totalTokens) ? row.totalTokens : null,
    costUsd: Number.isFinite(row.estimatedCostUsd) ? row.estimatedCostUsd : null,
  };
}

/** Every team agent with its sessions, the busiest first, then the most recent. */
export function groupActivity(rows) {
  const sessions = (rows ?? []).map(activitySession).filter(Boolean).sort(bySession);
  const agents = TEAM.map((agent) => {
    const own = sessions.filter((session) => session.agentId === agent.id);
    return { ...agent, working: own.some((session) => session.state === 'working'), lastAt: own[0]?.lastAt ?? 0, sessions: own };
  });
  return agents.sort((a, b) => Number(b.working) - Number(a.working) || b.lastAt - a.lastAt);
}

/** Which agents have a run going in any of their sessions. */
export function busyAgents(rows) {
  const busy = Object.fromEntries(TEAM_IDS.map((id) => [id, false]));
  for (const row of rows ?? []) {
    const agentId = sessionAgent(row?.key);
    if (agentId && row.hasActiveRun) busy[agentId] = true;
  }
  return busy;
}

function clip(text, max) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * The gist of one session from its chat items: the task it was given (the first message of a
 * hand-off, the latest message in a chat), the latest steps, the latest reply and a failure
 * that came after it.
 */
export function describeSession(items, kind) {
  const list = items ?? [];
  const asks = list.filter((item) => item.kind === 'user' || item.kind === 'handoff');
  const ask = kind === 'handoff' ? asks[0] : asks.at(-1);
  const after = ask ? list.slice(list.indexOf(ask) + 1) : list;
  const reply = after.filter((item) => item.kind === 'agent').at(-1) ?? null;
  const lastError = after.filter((item) => item.kind === 'error').at(-1) ?? null;
  const error = lastError && (!reply || after.indexOf(lastError) > after.indexOf(reply)) ? lastError : null;
  return {
    task: ask ? clip(ask.text, 400) : null,
    // Set when the task came from another agent (a hand-off into this agent's chat).
    taskFrom: ask?.kind === 'handoff' ? (teamMember(ask.from)?.name ?? 'another agent') : null,
    steps: after.filter((item) => item.kind === 'activity').slice(-3).map((item) => clip(item.text, 160)),
    reply: reply ? clip(reply.text, 600) : null,
    error: error ? clip(error.text, 300) : null,
  };
}
