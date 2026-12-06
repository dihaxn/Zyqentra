import Link from 'next/link';
import { PLATFORM_LABELS, captionFor, contentDir, groupPosts, listPosts } from '../../../lib/content.mjs';
import { relativeTime } from '../../../lib/board.mjs';
import { publishReadiness, publishSettings } from '../../../lib/publish.mjs';
import { EmptyState, Icon, Notice, PageHeader } from '../../ui';
import { ReviewForms } from './review-forms';

export const dynamic = 'force-dynamic';

const STATUS = {
  pending: { label: 'Waiting for you', className: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200' },
  approved: { label: 'Approved', className: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' },
  publishing: { label: 'Publishing', className: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' },
  published: { label: 'Published', className: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' },
  partial: { label: 'Partly published', className: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  failed: { label: 'Failed', className: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200' },
  rejected: { label: 'Rejected', className: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300' },
};

const TABS = [
  { id: 'review', label: 'To review' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'history', label: 'History' },
];

function load() {
  return { posts: listPosts(contentDir()), readiness: publishReadiness(publishSettings()), now: Date.now() };
}

function Media({ post }) {
  if (!post.media) {
    return (
      <div className="flex aspect-[4/5] items-center justify-center rounded-xl bg-stone-100 p-6 text-center text-sm text-stone-500 dark:bg-stone-800 dark:text-stone-400">
        Text-only post
      </div>
    );
  }
  const src = `/content/media/${post.media.file}`;
  return post.media.kind === 'video' ? (
    <video src={src} controls preload="metadata" className="aspect-[9/16] max-h-[32rem] w-full rounded-xl bg-black object-contain" />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={post.title ?? 'Post image'} className="w-full rounded-xl bg-stone-100 object-contain dark:bg-stone-800" />
  );
}

function Results({ post }) {
  const entries = Object.entries(post.results ?? {});
  if (entries.length === 0) return null;
  return (
    <ul className="space-y-1.5 text-sm">
      {entries.map(([platform, result]) => (
        <li key={platform} className="flex flex-wrap items-center gap-x-2">
          <span className="font-medium">{PLATFORM_LABELS[platform]}</span>
          {result.status === 'published' ? (
            <>
              <span className="text-emerald-700 dark:text-emerald-400">published</span>
              {result.url && (
                <a href={result.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-orange-700 hover:underline dark:text-orange-400">
                  View post
                  <Icon name="external" className="size-3.5" />
                </a>
              )}
              {result.note && <span className="text-stone-500 dark:text-stone-400">{result.note}</span>}
            </>
          ) : (
            <span className="text-red-700 dark:text-red-400">{result.error}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function PostCard({ post, readiness, now, reviewable }) {
  const status = STATUS[post.status] ?? STATUS.pending;
  return (
    <li className="grid gap-6 rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900 md:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="md:sticky md:top-6 md:self-start">
        <Media post={post} />
      </div>
      <div className="min-w-0 space-y-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${status.className}`}>{status.label}</span>
            {post.platforms.map((platform) => (
              <span key={platform} className="rounded-md border border-stone-200 px-2 py-0.5 text-xs text-stone-600 dark:border-stone-700 dark:text-stone-300">
                {PLATFORM_LABELS[platform]}
              </span>
            ))}
          </div>
          <h2 className="mt-2 text-lg font-semibold">{post.title ?? 'Untitled post'}</h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Made by the Marketer {relativeTime(post.createdAt, now)}
            {post.suggestedAt ? `, suggested for ${new Date(post.suggestedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
          </p>
        </div>
        {post.rationale && (
          <p className="border-l-2 border-orange-500 pl-3 text-sm text-stone-700 dark:text-stone-300">{post.rationale}</p>
        )}
        {(post.campaign || post.cardId) && (
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {post.campaign ? `Campaign: ${post.campaign}` : ''}
            {post.campaign && post.cardId ? '. ' : ''}
            {post.cardId ? `Card ${post.cardId}` : ''}
          </p>
        )}
        <Results post={post} />
        {post.review?.note && <p className="text-sm text-stone-600 dark:text-stone-300">Your feedback: {post.review.note}</p>}
        {reviewable && post.status !== 'publishing' ? (
          <ReviewForms post={post} readiness={readiness} />
        ) : (
          post.status !== 'publishing' && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-stone-600 dark:text-stone-300">Show captions</summary>
              <div className="mt-3 space-y-3">
                {post.platforms.map((platform) => (
                  <div key={platform}>
                    <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{PLATFORM_LABELS[platform]}</p>
                    <p className="whitespace-pre-wrap">{captionFor(post, platform)}</p>
                  </div>
                ))}
              </div>
            </details>
          )
        )}
      </div>
    </li>
  );
}

export default async function ContentPage({ searchParams }) {
  const { tab: requested } = await searchParams;
  const { posts, readiness, now } = load();
  const grouped = groupPosts(posts);
  const groups = { review: grouped.review, attention: grouped.attention, history: grouped.done };
  const tab = TABS.some((item) => item.id === requested) ? requested : 'review';
  const missing = Object.entries(readiness).filter(([, problem]) => problem);
  const empty = {
    review: ['Nothing waiting for you', 'When the Marketer finishes a post it appears here for your approval. Ask for one in Chat.'],
    attention: ['Nothing needs attention', 'Posts that failed to publish on a platform show up here so you can retry.'],
    history: ['No history yet', 'Published and rejected posts are kept here.'],
  };

  return (
    <main>
      <PageHeader
        title="Content"
        description={
          groups.review.length > 0
            ? `${groups.review.length} ${groups.review.length === 1 ? 'post is' : 'posts are'} waiting for your approval.`
            : 'Posts from the Marketer wait here until you approve them.'
        }
      />
      <div className="space-y-6 px-4 py-6 sm:px-8">
        {missing.length > 0 && (
          <Notice title="Publishing is not fully connected yet">
            <p>The crew can still make and queue posts. To publish, add these to the console’s settings:</p>
            <ul className="list-disc pl-5">
              {missing.map(([platform, problem]) => (
                <li key={platform}>
                  {PLATFORM_LABELS[platform]}: {problem}
                </li>
              ))}
            </ul>
          </Notice>
        )}
        <nav aria-label="Content views" className="relative flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
          {TABS.map((item) => (
            <Link
              key={item.id}
              href={item.id === 'review' ? '/content' : `/content?tab=${item.id}`}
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
            {groups[tab].map((post) => (
              <PostCard key={post.id} post={post} readiness={readiness} now={now} reviewable={tab !== 'history'} />
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
