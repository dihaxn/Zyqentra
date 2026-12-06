import Link from 'next/link';
import { relativeTime, statusLabel } from '../../../lib/board.mjs';
import { loadTeam } from '../../../lib/team-data.mjs';
import { Avatar, BUTTON, GatewayError, Icon, PageHeader } from '../../ui';

export const dynamic = 'force-dynamic';

async function load() {
  try {
    return { team: await loadTeam(), error: null, now: Date.now() };
  } catch (error) {
    return { team: [], error: error instanceof Error ? error.message : String(error), now: Date.now() };
  }
}

function money(value) {
  return value === null ? null : `$${value.toFixed(2)}`;
}

function AgentRow({ agent, now }) {
  return (
    <li className="grid gap-4 p-5 md:grid-cols-[14rem_minmax(0,1fr)_auto] md:items-start">
      <div className="flex items-center gap-3">
        <Avatar agent={agent} size="lg" busy={agent.busy} />
        <div className="min-w-0">
          <h2 className="font-semibold">{agent.name}</h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">{agent.role}</p>
          {!agent.configured && <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">Not set up on the gateway</p>}
        </div>
      </div>

      <div className="min-w-0 space-y-3">
        {agent.last ? (
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {agent.busy ? 'Working now. ' : ''}Last message from {agent.last.kind === 'user' ? 'you' : agent.name}, {relativeTime(agent.last.at, now)}
            </p>
            <p className="mt-1 line-clamp-2 text-sm text-stone-700 dark:text-stone-300">{agent.last.text}</p>
          </div>
        ) : (
          <p className="text-sm text-stone-500 dark:text-stone-400">{agent.summary}</p>
        )}
        {agent.cards.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {agent.cards.slice(0, 3).map((card) => (
              <li key={card.id} className="max-w-full rounded-lg bg-stone-100 px-2.5 py-1 text-xs dark:bg-stone-800">
                <span className="font-medium">{card.title}</span>
                <span className="text-stone-500 dark:text-stone-400">, {statusLabel(card.status).toLowerCase()}</span>
              </li>
            ))}
            {agent.cards.length > 3 && <li className="px-1 py-1 text-xs text-stone-500 dark:text-stone-400">and {agent.cards.length - 3} more</li>}
          </ul>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 md:flex-col md:items-end">
        <dl className="text-right text-xs text-stone-500 dark:text-stone-400">
          <div>
            <dt className="sr-only">Open cards</dt>
            <dd className="tabular-nums">{agent.cards.length} open {agent.cards.length === 1 ? 'card' : 'cards'}</dd>
          </div>
          {agent.tokens !== null && (
            <div>
              <dt className="sr-only">Usage</dt>
              <dd className="tabular-nums">
                {agent.tokens.toLocaleString()} tokens{money(agent.costUsd) ? `, about ${money(agent.costUsd)}` : ''}
              </dd>
            </div>
          )}
        </dl>
        <Link href={`/chat/${agent.id}`} className={`${BUTTON.secondary} whitespace-nowrap`}>
          <Icon name="chat" className="size-4" />
          Chat with {agent.name}
        </Link>
      </div>
    </li>
  );
}

export default async function TeamPage() {
  const { team, error, now } = await load();
  const working = team.filter((agent) => agent.busy).length;
  return (
    <main>
      <PageHeader
        title="Team"
        description={error ? 'Waiting for the gateway.' : working > 0 ? `${working} of ${team.length} agents are working right now.` : `All ${team.length} agents are idle.`}
      />
      <div className="px-4 py-6 sm:px-8">
        {error ? (
          <GatewayError error={error} />
        ) : (
          <ul className="divide-y divide-stone-200 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {team.map((agent) => (
              <AgentRow key={agent.id} agent={agent} now={now} />
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
