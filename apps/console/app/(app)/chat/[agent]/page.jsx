import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadChat } from '../../../../lib/team-data.mjs';
import { TEAM, TIER_LABELS, teamMember } from '../../../../lib/team.mjs';
import { Avatar, GatewayError } from '../../../ui';
import { ChatPanel } from '../chat-panel';

export const dynamic = 'force-dynamic';

async function load(agentId) {
  try {
    const chat = await loadChat(agentId);
    // Keep polling for two minutes when the agent is already working.
    return { chat: { ...chat, pollUntil: chat.busy ? Date.now() + 120_000 : 0 }, error: null };
  } catch (caught) {
    return { chat: null, error: caught instanceof Error ? caught.message : String(caught) };
  }
}

export default async function ChatPage({ params }) {
  const { agent: agentId } = await params;
  const agent = teamMember(agentId);
  if (!agent) notFound();
  const { chat, error } = await load(agent.id);

  return (
    <main className="flex min-h-[calc(100dvh-7rem)] flex-col lg:min-h-screen">
      <header className="z-10 border-b border-stone-200 bg-stone-50 px-4 py-4 dark:border-stone-800 dark:bg-stone-950 sm:px-8 lg:sticky lg:top-0">
        <div className="flex items-center gap-3">
          <Avatar agent={agent} size="md" busy={Boolean(chat?.busy)} />
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight">{agent.name}</h1>
            <p className="truncate text-sm text-stone-500 dark:text-stone-400">
              {agent.role}
              <span className="hidden sm:inline"> · {TIER_LABELS[agent.tier]}</span>
            </p>
          </div>
        </div>
        {/* On small screens the crew rail is hidden, so switch agents here. */}
        <nav aria-label="Agents" className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 lg:hidden">
          {TEAM.map((member) => (
            <Link
              key={member.id}
              href={`/chat/${member.id}`}
              aria-current={member.id === agent.id ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${
                member.id === agent.id
                  ? 'border-stone-900 bg-stone-900 text-white dark:border-white dark:bg-white dark:text-stone-900'
                  : 'border-stone-300 text-stone-700 dark:border-stone-700 dark:text-stone-300'
              }`}
            >
              <span aria-hidden>{member.emoji}</span>
              {member.name}
            </Link>
          ))}
        </nav>
      </header>
      {error ? (
        <div className="px-4 py-6 sm:px-8">
          <GatewayError error={error} />
        </div>
      ) : (
        <ChatPanel key={agent.id} agent={agent} initial={chat} />
      )}
    </main>
  );
}
