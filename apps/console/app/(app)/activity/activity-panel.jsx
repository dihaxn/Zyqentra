'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { STATE_LABELS } from '../../../lib/activity.mjs';
import { relativeTime } from '../../../lib/board.mjs';
import { Avatar, BUTTON, EmptyState, Icon, Notice, PANEL } from '../../ui';
import { refreshActivity } from './actions';

const STATE_TINTS = {
  working: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  failed: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  stopped: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  done: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
  idle: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
};
// Sessions shown per agent before "and N more".
const SHOWN = 4;

function Session({ session, now }) {
  const { detail } = session;
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className={`rounded-full px-2 py-0.5 font-medium ${STATE_TINTS[session.state]}`}>{STATE_LABELS[session.state]}</span>
        <span className="font-medium text-stone-700 dark:text-stone-300">{session.origin.label}</span>
        <span className="text-stone-500 dark:text-stone-400">{relativeTime(session.lastAt, now)}</span>
      </div>
      {detail?.task && (
        <p className="text-sm text-stone-800 dark:text-stone-200">
          <span className="font-medium">
            {detail.taskFrom ? `From ${detail.taskFrom}: ` : session.origin.kind === 'handoff' ? 'Task: ' : 'Asked: '}
          </span>
          <span className="break-words">{detail.task}</span>
        </p>
      )}
      {detail?.steps.length > 0 && (
        <ul className="space-y-0.5 text-xs text-stone-500 dark:text-stone-400">
          {detail.steps.map((step, index) => (
            <li key={index} className="break-words">
              {step}
            </li>
          ))}
        </ul>
      )}
      {detail?.reply && (
        <p className="line-clamp-4 whitespace-pre-wrap break-words rounded-xl bg-stone-50 px-3 py-2 text-sm text-stone-700 dark:bg-stone-950 dark:text-stone-300">
          {detail.reply}
        </p>
      )}
      {detail?.error && <p className="break-words text-sm text-red-700 dark:text-red-400">{detail.error}</p>}
      {!detail && session.state !== 'idle' && <p className="text-xs text-stone-500 dark:text-stone-400">Details of older sessions are not loaded.</p>}
    </li>
  );
}

function AgentCard({ agent, now }) {
  const shown = agent.sessions.slice(0, SHOWN);
  const more = agent.sessions.length - shown.length;
  return (
    <li className={`${PANEL} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar agent={agent} size="md" busy={agent.working} />
          <div className="min-w-0">
            <h2 className="font-semibold">{agent.name}</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {agent.working ? 'Working now' : `Last active ${relativeTime(agent.lastAt, now)}`}
            </p>
          </div>
        </div>
        <Link href={`/chat/${agent.id}`} className={`${BUTTON.secondary} whitespace-nowrap`}>
          <Icon name="chat" className="size-4" />
          Open chat
        </Link>
      </div>
      <ul className="mt-4 divide-y divide-stone-200 border-t border-stone-200 pt-4 dark:divide-stone-800 dark:border-stone-800">
        {shown.map((session) => (
          <Session key={session.key} session={session} now={now} />
        ))}
      </ul>
      {more > 0 && (
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          and {more} more {more === 1 ? 'session' : 'sessions'} in the last 24 hours
        </p>
      )}
    </li>
  );
}

export function ActivityPanel({ initial }) {
  const [agents, setAgents] = useState(initial.agents);
  const [now, setNow] = useState(initial.now);
  const [message, setMessage] = useState(null);
  const working = agents.filter((agent) => agent.working);

  // Refresh every 10 seconds while someone works, every 30 otherwise, and not in a hidden tab.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.hidden) return;
      const result = await refreshActivity().catch(() => null);
      if (!alive || !result) return;
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      setMessage(null);
      setAgents(result.agents);
      setNow(result.now);
    };
    const timer = setInterval(tick, working.length > 0 ? 10_000 : 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [working.length]);

  const active = agents.filter((agent) => agent.sessions.length > 0);
  const quiet = agents.filter((agent) => agent.sessions.length === 0);

  return (
    <div className="space-y-5">
      <p className="text-sm text-stone-600 dark:text-stone-400">
        {working.length > 0
          ? `${working.map((agent) => agent.name).join(', ')} ${working.length === 1 ? 'is' : 'are'} working right now.`
          : 'Nobody is working right now.'}
      </p>
      {message && <Notice title="Could not refresh">{message}</Notice>}
      {active.length === 0 ? (
        <EmptyState title="No activity in the last 24 hours">Ask the Lead for something in Chat and the work shows up here.</EmptyState>
      ) : (
        <ul className="grid gap-4 xl:grid-cols-2">
          {active.map((agent) => (
            <AgentCard key={agent.id} agent={agent} now={now} />
          ))}
        </ul>
      )}
      {quiet.length > 0 && active.length > 0 && (
        <p className="text-sm text-stone-500 dark:text-stone-400">Quiet in the last 24 hours: {quiet.map((agent) => agent.name).join(', ')}.</p>
      )}
    </div>
  );
}
