import { githubRef, groupCards, proofSummary, relativeTime } from '../../lib/board.mjs';
import { callGateway, listAllCards } from '../../lib/gateway.mjs';
import { teamMember } from '../../lib/team.mjs';
import { Avatar, EmptyState, GatewayError } from '../ui';
import { BoardHeader, MoveCardForm } from './board-controls';

export const dynamic = 'force-dynamic';

// A colour per column so a card's stage reads at a glance.
const COLUMN_DOT = {
  triage: 'bg-stone-400',
  backlog: 'bg-stone-300 dark:bg-stone-600',
  todo: 'bg-sky-500',
  ready: 'bg-violet-500',
  running: 'bg-orange-500',
  review: 'bg-amber-500',
  blocked: 'bg-red-500',
  done: 'bg-emerald-500',
};

const PRIORITY = {
  urgent: { label: 'Urgent', className: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' },
  high: { label: 'High', className: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  low: { label: 'Low', className: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' },
};

async function loadBoard() {
  try {
    const { cards, complete } = await listAllCards();
    return { cards, complete, error: null, now: Date.now() };
  } catch (error) {
    return { cards: [], complete: true, error: error instanceof Error ? error.message : String(error), now: Date.now() };
  }
}

function Card({ card, now }) {
  const ref = githubRef(card.sourceUrl);
  const proof = proofSummary(card);
  const agent = teamMember(card.agentId);
  const priority = PRIORITY[card.priority];
  return (
    <li className="rounded-xl border border-stone-200 bg-white p-3.5 shadow-sm shadow-stone-900/5 dark:border-stone-800 dark:bg-stone-900">
      {priority && <span className={`mb-2 inline-block rounded-md px-1.5 py-0.5 text-xs font-semibold ${priority.className}`}>{priority.label}</span>}
      <p className="text-sm font-semibold leading-snug">{card.title}</p>
      {card.labels?.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1">
          {card.labels.map((label) => (
            <li key={label} className="rounded-md bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">
              {label}
            </li>
          ))}
        </ul>
      )}
      {(ref || card.sourceUrl || proof.passed > 0 || proof.failed > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          {card.sourceUrl && (
            <a href={card.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-orange-700 hover:underline dark:text-orange-400">
              {ref ? `${ref.kind} #${ref.number}` : 'Link'}
            </a>
          )}
          {(proof.passed > 0 || proof.failed > 0) && (
            <span title={proof.entries.map((entry) => `${entry.label ?? entry.command}: ${entry.status}`).join('\n')} className="tabular-nums">
              {proof.passed > 0 && <span className="text-emerald-700 dark:text-emerald-400">{proof.passed} passed</span>}
              {proof.passed > 0 && proof.failed > 0 && ', '}
              {proof.failed > 0 && <span className="text-red-700 dark:text-red-400">{proof.failed} failed</span>}
            </span>
          )}
        </div>
      )}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-stone-100 pt-2.5 dark:border-stone-800">
        <span className="flex min-w-0 items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
          {agent ? <Avatar agent={agent} size="sm" /> : <span className="size-7 rounded-full border border-dashed border-stone-300 dark:border-stone-700" />}
          <span className="truncate">{agent ? agent.name : 'Unassigned'}</span>
        </span>
        <span className="shrink-0 text-xs text-stone-400 dark:text-stone-500">{relativeTime(card.updatedAt, now)}</span>
      </div>
      <div className="mt-1.5">
        <MoveCardForm id={card.id} status={card.status} title={card.title} />
      </div>
    </li>
  );
}

export default async function BoardPage() {
  const { cards, complete, error, now } = await loadBoard();
  const columns = groupCards(cards);
  const count = (status) => columns.find((column) => column.status === status)?.cards.length ?? 0;
  const open = cards.filter((card) => card.status !== 'done' && !card.metadata?.archivedAt).length;
  const description = error
    ? 'Waiting for the gateway.'
    : open === 0
      ? 'No open work. Add a card or ask the Lead to plan something.'
      : `${open} open, ${count('running')} in progress, ${count('review')} waiting for your review.`;

  return (
    <main>
      <BoardHeader description={description} canEdit={!error} />
      <div className="space-y-4 px-4 py-6 sm:px-8">
        {error ? (
          <GatewayError error={error} />
        ) : (
          <>
            {!complete && (
              <p className="text-sm text-amber-700 dark:text-amber-300">Showing the first {cards.length} cards. Archive finished work to see the rest.</p>
            )}
            {cards.length === 0 ? (
              <EmptyState title="The board is empty">
                Add a card with New card, or open Chat and tell the Lead what you want done. It will create the cards and assign the crew.
              </EmptyState>
            ) : (
              <div className="relative -mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:scroll-px-8 sm:px-8">
                {columns.map((column) => (
                  <section key={column.status} aria-labelledby={`col-${column.status}`} className={`${column.cards.length === 0 ? 'w-44' : 'w-72'} shrink-0 snap-start`}>
                    <h2 id={`col-${column.status}`} className="mb-3 flex items-center gap-2 px-1 text-sm font-semibold">
                      <span className={`size-2 rounded-full ${COLUMN_DOT[column.status]}`} />
                      {column.label}
                      <span className="ml-auto text-xs font-medium tabular-nums text-stone-500 dark:text-stone-400">{column.cards.length}</span>
                    </h2>
                    {column.cards.length === 0 ? (
                      <div className="h-20 rounded-xl border border-dashed border-stone-200 dark:border-stone-800" />
                    ) : (
                      <ul className="space-y-3">
                        {column.cards.map((card) => (
                          <Card key={card.id} card={card} now={now} />
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
