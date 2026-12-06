import Link from 'next/link';
import { DESTINATION_LABELS, KIND_LABELS, adLimits, committedThisMonth, groupProposals, listProposals, writeLimits } from '../../../lib/ads.mjs';
import { adsReadiness } from '../../../lib/ads-api.mjs';
import { relativeTime } from '../../../lib/board.mjs';
import { contentDir, readPost } from '../../../lib/content.mjs';
import { EmptyState, Notice, PageHeader } from '../../ui';
import { ApproveForms, PauseForm, RefreshButton } from './ad-forms';

export const dynamic = 'force-dynamic';

const STATUS = {
  pending: { label: 'Waiting for you', className: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200' },
  creating: { label: 'Creating', className: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' },
  active: { label: 'Running', className: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' },
  paused: { label: 'Paused', className: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  ended: { label: 'Ended', className: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300' },
  failed: { label: 'Not launched', className: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200' },
  rejected: { label: 'Rejected', className: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300' },
};

const TABS = [
  { id: 'review', label: 'To approve' },
  { id: 'running', label: 'Running' },
  { id: 'history', label: 'History' },
];

const money = (currency, amount) => `${currency} ${Number(amount ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

function Creative({ dir, proposal }) {
  let post = null;
  try {
    if (proposal.postId) post = readPost(dir, proposal.postId);
  } catch {
    post = null;
  }
  if (!post) return <div className="flex aspect-square items-center justify-center rounded-xl bg-stone-100 p-4 text-center text-sm text-stone-500 dark:bg-stone-800 dark:text-stone-400">{proposal.kind === 'pause' ? 'Pause request' : 'Post not found'}</div>;
  const src = post.media ? `/content/media/${post.media.file}` : null;
  return (
    <figure className="space-y-2">
      {src && post.media.kind === 'video' ? (
        <video src={src} controls preload="metadata" className="aspect-[9/16] max-h-80 w-full rounded-xl bg-black object-contain" />
      ) : src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={post.title ?? 'Ad image'} className="w-full rounded-xl bg-stone-100 object-contain dark:bg-stone-800" />
      ) : null}
      <figcaption className="line-clamp-4 whitespace-pre-wrap text-xs text-stone-500 dark:text-stone-400">{proposal.primaryText ?? post.caption}</figcaption>
    </figure>
  );
}

function Facts({ proposal }) {
  const audience = proposal.audience;
  const rows = [
    ['Goal', proposal.kind === 'boost' ? 'More reach and engagement on the post' : proposal.kind === 'messages' ? `New chats on ${DESTINATION_LABELS[proposal.destination]}` : proposal.kind === 'traffic' ? 'Visits to a page' : 'Stop a running campaign'],
    proposal.kind === 'boost' && ['Post on', DESTINATION_LABELS[proposal.platform] ?? 'Instagram'],
    proposal.link && ['Opens', proposal.link],
    proposal.headline && ['Headline', proposal.headline],
    audience && ['Audience', `${audience.countries.join(', ')}, age ${audience.ageMin} to ${audience.ageMax}${audience.genders === 'all' ? '' : `, ${audience.genders}`}`],
    proposal.budget && ['Budget', `${money(proposal.budget.currency, proposal.budget.daily)} a day for ${proposal.budget.days} days, at most ${money(proposal.budget.currency, proposal.budget.total)}`],
    proposal.meta?.endsAt && ['Ends', new Date(proposal.meta.endsAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })],
    proposal.expected && ['Expected', proposal.expected],
  ].filter(Boolean);
  return (
    <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-stone-500 dark:text-stone-400">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProposalCard({ dir, proposal, limits, left, connected, now }) {
  const status = STATUS[proposal.status] ?? STATUS.pending;
  const results = proposal.results;
  return (
    <li className="grid gap-6 rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900 md:grid-cols-[12rem_minmax(0,1fr)]">
      <Creative dir={dir} proposal={proposal} />
      <div className="min-w-0 space-y-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${status.className}`}>{status.label}</span>
            <span className="rounded-md border border-stone-200 px-2 py-0.5 text-xs text-stone-600 dark:border-stone-700 dark:text-stone-300">{KIND_LABELS[proposal.kind]}</span>
          </div>
          <h2 className="mt-2 text-lg font-semibold">{proposal.name}</h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">Proposed by the Ads agent {relativeTime(proposal.createdAt, now)}</p>
        </div>
        <p className="border-l-2 border-orange-500 pl-3 text-sm text-stone-700 dark:text-stone-300">{proposal.rationale}</p>
        <Facts proposal={proposal} />
        {results && (
          <p className="text-sm">
            <span className="font-medium">So far:</span> spent {money(proposal.budget?.currency ?? limits.currency, results.spend)}, reached {Number(results.reach).toLocaleString()} people, {Number(results.clicks).toLocaleString()} clicks
            <span className="text-stone-500 dark:text-stone-400"> (updated {relativeTime(results.at, now)})</span>
          </p>
        )}
        {proposal.error && <p className="text-sm text-red-700 dark:text-red-400">{proposal.error}</p>}
        {proposal.review?.note && <p className="text-sm text-stone-600 dark:text-stone-300">Your feedback: {proposal.review.note}</p>}
        {(proposal.status === 'pending' || proposal.status === 'failed') && <ApproveForms proposal={proposal} limits={limits} left={left} connected={connected} />}
        {proposal.status === 'active' && <PauseForm id={proposal.id} />}
      </div>
    </li>
  );
}

function load() {
  const dir = contentDir();
  const now = Date.now();
  let limits;
  let limitsError = null;
  try {
    limits = adLimits();
    writeLimits(dir, limits);
  } catch (error) {
    limitsError = error instanceof Error ? error.message : String(error);
    limits = { currency: 'LKR', dailyCap: 0, monthlyCap: 0 };
  }
  const proposals = listProposals(dir);
  const groups = groupProposals(proposals);
  const committed = committedThisMonth(proposals, now);
  const left = Math.max(0, limits.monthlyCap - committed);
  return { dir, now, limits, limitsError, proposals, groups, committed, left };
}

export default async function AdsPage({ searchParams }) {
  const { tab: requested } = await searchParams;
  const { dir, now, limits, limitsError, proposals, groups, committed, left } = load();
  const tab = TABS.some((item) => item.id === requested) ? requested : 'review';
  const problem = adsReadiness();
  const empty = {
    review: ['Nothing to approve', 'When the Ads agent proposes a campaign or a boost it waits here. Ask for one in Chat.'],
    running: ['Nothing is running', 'Approved campaigns show here with their results and a pause button.'],
    history: ['No history yet', 'Ended and rejected proposals are kept here.'],
  };
  const used = limits.monthlyCap > 0 ? Math.min(100, Math.round((committed / limits.monthlyCap) * 100)) : 0;

  return (
    <main>
      <PageHeader
        title="Ads"
        description={
          groups.review.length > 0
            ? `${groups.review.length} ${groups.review.length === 1 ? 'proposal is' : 'proposals are'} waiting. Nothing spends until you approve it.`
            : 'Campaigns and boosts wait here. Nothing spends until you approve it.'
        }
      >
        {groups.running.length > 0 && <RefreshButton />}
      </PageHeader>
      <div className="space-y-6 px-4 py-6 sm:px-8">
        {limitsError && <Notice tone="error" title="The budget caps are not valid">{limitsError}</Notice>}
        {problem && (
          <Notice title="Ads are not connected yet">
            <p>The Ads agent can still propose. To launch from here: {problem}</p>
          </Notice>
        )}
        <section aria-label="Budget caps" className="rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">This month</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Caps: {money(limits.currency, limits.dailyCap)} a day per campaign, {money(limits.currency, limits.monthlyCap)} a month
            </p>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800" role="img" aria-label={`${used}% of the monthly cap committed`}>
            <div className="h-full rounded-full bg-orange-500" style={{ width: `${used}%` }} />
          </div>
          <p className="mt-2 text-sm tabular-nums">
            {money(limits.currency, committed)} committed, {money(limits.currency, left)} left
          </p>
        </section>
        <nav aria-label="Ad views" className="relative flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
          {TABS.map((item) => (
            <Link
              key={item.id}
              href={item.id === 'review' ? '/ads' : `/ads?tab=${item.id}`}
              aria-current={tab === item.id ? 'page' : undefined}
              className={`-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${
                tab === item.id
                  ? 'border-orange-600 text-stone-900 dark:text-white'
                  : 'border-transparent text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
              }`}
            >
              {item.label}
              <span className="rounded-full bg-stone-200 px-1.5 text-xs tabular-nums dark:bg-stone-800">{groups[item.id].length}</span>
            </Link>
          ))}
        </nav>
        {groups[tab].length === 0 ? (
          <EmptyState title={empty[tab][0]}>{empty[tab][1]}</EmptyState>
        ) : (
          <ul className="space-y-5">
            {groups[tab].map((proposal) => (
              <ProposalCard key={proposal.id} dir={dir} proposal={proposal} limits={limits} left={left} connected={!problem} now={now} />
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
