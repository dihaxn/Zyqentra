import Link from 'next/link';
import { relativeTime } from '../../../lib/board.mjs';
import { contentDir, formatWhen } from '../../../lib/content.mjs';
import { CHANNEL_LABELS, REPLY_LIMITS, THREAD_ID, autoSendProblem, inboxReadiness, inboxSettings, listThreads, replyProblem } from '../../../lib/inbox.mjs';
import { EmptyState, Icon, Notice, PageHeader } from '../../ui';
import { AutoRefresh, ReplyForm } from './reply-form';

export const dynamic = 'force-dynamic';

const STATE = {
  needs_draft: { label: 'Drafting', className: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' },
  drafted: { label: 'Draft ready', className: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200' },
  handoff: { label: 'Needs you', className: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200' },
  answered: { label: 'Answered', className: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300' },
};

const CHANNEL_TINT = {
  messenger: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  instagram: 'bg-pink-100 text-pink-900 dark:bg-pink-950 dark:text-pink-200',
  whatsapp: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
};

const INTENT_LABELS = {
  greeting: 'a greeting',
  services: 'what we offer',
  hours_contact: 'hours and contact details',
  collect_details: 'collecting order details',
  pricing: 'pricing',
  order: 'an order',
  support: 'support',
  complaint: 'a complaint',
  other: 'something else',
};

const LEAD_LABELS = {
  name: 'Name',
  business: 'Business',
  service: 'Service',
  need: 'What they need',
  budget: 'Budget',
  deadline: 'Deadline',
  phone: 'Phone',
  email: 'Email',
  notes: 'Notes',
};

const SENT_BY = { human: 'You', assistant: 'Inbox agent', business: 'Sent from the app' };

function customerName(thread) {
  return thread.customer.name ?? (thread.channel === 'whatsapp' ? `+${thread.customer.address}` : `${CHANNEL_LABELS[thread.channel]} customer`);
}

function Pill({ className, children }) {
  return <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${className}`}>{children}</span>;
}

function ThreadList({ threads, selected, view, now }) {
  return (
    <ul className="divide-y divide-stone-200 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
      {threads.map((thread) => {
        const last = thread.messages[thread.messages.length - 1];
        const active = thread.id === selected;
        return (
          <li key={thread.id}>
            <Link
              href={`/inbox?c=${thread.id}${view === 'all' ? '&view=all' : ''}`}
              aria-current={active ? 'true' : undefined}
              className={`block px-4 py-3 ${active ? 'bg-orange-50 dark:bg-orange-950/30' : 'hover:bg-stone-50 dark:hover:bg-stone-800/60'}`}
            >
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{customerName(thread)}</span>
                <Pill className={STATE[thread.state].className}>{STATE[thread.state].label}</Pill>
              </span>
              <span className="mt-1 block truncate text-sm text-stone-600 dark:text-stone-300">
                {last?.dir === 'out' ? 'You: ' : ''}
                {last?.text ?? ''}
              </span>
              <span className="mt-1 flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                <Pill className={CHANNEL_TINT[thread.channel]}>{CHANNEL_LABELS[thread.channel]}</Pill>
                {relativeTime(last?.at ?? thread.updatedAt, now)}
                {thread.lead && <span>· order details saved</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Messages({ thread }) {
  return (
    <ol className="space-y-3">
      {thread.messages.slice(-60).map((message) => (
        <li key={message.id} className={`flex ${message.dir === 'out' ? 'justify-end' : 'justify-start'}`}>
          <div className="max-w-[85%]">
            <p
              className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm ${
                message.dir === 'out' ? 'bg-brand-ink text-white dark:bg-white dark:text-brand-ink' : 'bg-stone-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100'
              }`}
            >
              {message.text}
            </p>
            <p className={`mt-1 text-xs text-stone-500 dark:text-stone-400 ${message.dir === 'out' ? 'text-right' : ''}`}>
              {message.dir === 'out' ? `${SENT_BY[message.by] ?? 'Sent'}, ` : ''}
              {formatWhen(message.at)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Lead({ lead }) {
  const rows = Object.entries(LEAD_LABELS).filter(([field]) => lead[field]);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="lead-heading" className="rounded-xl border border-stone-200 p-4 dark:border-stone-800">
      <h3 id="lead-heading" className="text-sm font-semibold">
        Order details so far
      </h3>
      <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([field, label]) => (
          <div key={field} className={field === 'need' || field === 'notes' ? 'sm:col-span-2' : ''}>
            <dt className="text-xs text-stone-500 dark:text-stone-400">{label}</dt>
            <dd className="whitespace-pre-wrap break-words">{lead[field]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Conversation({ thread, settings, now, view }) {
  const waiting = thread.state !== 'answered';
  const draft = waiting ? thread.draft : null;
  // Only the 24-hour rule blocks the box; an empty box is not a problem to show.
  const blocked = replyProblem(thread, 'x', now);
  const holdReason = settings.mode === 'assisted' && draft && !draft.handoff ? autoSendProblem(thread, draft, { now, linkHosts: settings.linkHosts }) : null;
  const sent = thread.messages.filter((message) => message.dir === 'out').length;

  return (
    <article className="space-y-5 rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
      <header className="flex flex-wrap items-center gap-2">
        <Link href={view === 'all' ? '/inbox?view=all' : '/inbox'} className="text-sm font-medium text-orange-700 hover:underline lg:hidden dark:text-orange-400">
          All conversations
        </Link>
        <h2 className="min-w-0 flex-1 basis-full truncate text-lg font-semibold lg:basis-auto">{customerName(thread)}</h2>
        <Pill className={CHANNEL_TINT[thread.channel]}>{CHANNEL_LABELS[thread.channel]}</Pill>
        <Pill className={STATE[thread.state].className}>{STATE[thread.state].label}</Pill>
      </header>

      <Messages thread={thread} />
      {thread.lead && <Lead lead={thread.lead} />}

      {thread.state === 'needs_draft' && !blocked && (
        <p className="text-sm text-stone-500 dark:text-stone-400">The Inbox agent is writing a draft. It appears here in about a minute. You can also answer yourself.</p>
      )}
      {draft?.handoff && (
        <Notice title="The Inbox agent handed this one to you">
          <p>{draft.reason ?? 'It needs a decision only you can make.'}</p>
          <p>The text below is a holding reply you can send while you decide.</p>
        </Notice>
      )}
      {draft && !draft.handoff && (
        <p className="border-l-2 border-orange-500 pl-3 text-sm text-stone-700 dark:text-stone-300">
          The Inbox agent read this as {INTENT_LABELS[draft.intent] ?? 'a question'}.
          {holdReason ? ` It was not sent automatically: ${holdReason}` : settings.mode === 'assisted' ? ' It will be sent automatically in a moment.' : ''}
        </p>
      )}
      {blocked ? (
        <Notice title="The reply window has closed">
          <p>{blocked}</p>
        </Notice>
      ) : null}
      <ReplyForm
        key={`${thread.id}:${sent}:${thread.lastInboundId}`}
        threadId={thread.id}
        replyTo={thread.lastInboundId}
        draftText={draft?.text ?? ''}
        limit={REPLY_LIMITS[thread.channel]}
        blocked={blocked}
        waiting={waiting}
      />
    </article>
  );
}

function load() {
  const settings = inboxSettings();
  return { settings, readiness: inboxReadiness(settings), now: Date.now(), all: listThreads(contentDir()) };
}

export default async function InboxPage({ searchParams }) {
  const { c: requested, view: requestedView } = await searchParams;
  const { settings, readiness, now, all } = load();
  const waiting = all.filter((thread) => thread.state !== 'answered');
  const view = requestedView === 'all' ? 'all' : 'waiting';
  const threads = view === 'all' ? all : waiting;
  const picked = typeof requested === 'string' && THREAD_ID.test(requested) ? all.find((thread) => thread.id === requested) : null;
  const missing = Object.entries(readiness).filter(([, problem]) => problem);
  const tabs = [
    { id: 'waiting', label: 'Waiting', count: waiting.length, href: '/inbox' },
    { id: 'all', label: 'All', count: all.length, href: '/inbox?view=all' },
  ];

  return (
    <main>
      <AutoRefresh />
      <PageHeader
        title="Inbox"
        description={
          waiting.length > 0
            ? `${waiting.length} ${waiting.length === 1 ? 'customer is' : 'customers are'} waiting for a reply.`
            : 'Messages from Messenger, Instagram and WhatsApp arrive here.'
        }
      >
        <span className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-700">
          {settings.mode === 'assisted' ? 'Assisted: simple replies send themselves' : 'Draft mode: nothing is sent until you press Send'}
        </span>
      </PageHeader>
      <div className="space-y-6 px-4 py-6 sm:px-8">
        {missing.length > 0 && (
          <Notice title="The inbox is not fully connected yet">
            <p>Add these to the console’s settings. The setup steps are in docs/MARKETING-TEAM-PLAN.md.</p>
            <ul className="list-disc pl-5">
              {[...new Set(missing.map(([, problem]) => problem))].map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </Notice>
        )}
        <nav aria-label="Inbox views" className="relative flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
          {tabs.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              aria-current={view === item.id ? 'page' : undefined}
              className={`-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${
                view === item.id
                  ? 'border-orange-600 text-stone-900 dark:text-white'
                  : 'border-transparent text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
              }`}
            >
              {item.label}
              <span className="rounded-full bg-stone-200 px-1.5 text-xs tabular-nums dark:bg-stone-800">{item.count}</span>
            </Link>
          ))}
        </nav>
        {threads.length === 0 && !picked ? (
          <EmptyState title={view === 'all' ? 'No conversations yet' : 'Nobody is waiting'}>
            {view === 'all'
              ? 'When a customer writes to the Page, the Instagram account or the WhatsApp number, the conversation shows up here with a draft reply.'
              : 'Every customer has an answer. New messages show up here with a draft reply from the Inbox agent.'}
          </EmptyState>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
            <div className={picked ? 'hidden lg:block' : ''}>
              {threads.length > 0 ? (
                <ThreadList threads={threads} selected={picked?.id} view={view} now={now} />
              ) : (
                <p className="text-sm text-stone-500 dark:text-stone-400">Nobody else is waiting.</p>
              )}
            </div>
            {picked ? (
              <Conversation thread={picked} settings={settings} now={now} view={view} />
            ) : (
              <div className="hidden rounded-2xl border border-dashed border-stone-300 px-6 py-10 text-center text-sm text-stone-500 lg:block dark:border-stone-700 dark:text-stone-400">
                <Icon name="chat" className="mx-auto mb-2 size-6" />
                Pick a conversation to read it and send the reply.
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
