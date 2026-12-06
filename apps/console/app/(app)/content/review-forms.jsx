'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { BUTTON, FIELD, Icon } from '../../ui';
import { approveAndPublish, cancelSchedule, publishNow, rejectPost } from './actions';

const LABELS = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' };
const LIMIT = 2200;

function Submit({ children, pendingText, kind = 'primary' }) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className={BUTTON[kind]}>
      {pending ? pendingText : children}
    </button>
  );
}

function Message({ state }) {
  if (!state?.message) return null;
  return (
    <p role="status" className={`text-sm ${state.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
      {state.message}
    </p>
  );
}

function CaptionField({ post, platform }) {
  const [text, setText] = useState(post.captions?.[platform] ?? post.caption);
  const over = text.length > LIMIT;
  return (
    <label className="block text-sm">
      <span className="mb-1.5 flex items-baseline justify-between">
        <span className="font-medium">{LABELS[platform]} caption</span>
        <span className={`text-xs tabular-nums ${over ? 'text-red-600' : 'text-stone-400'}`}>
          {text.length} / {LIMIT}
        </span>
      </span>
      <textarea
        name={`caption-${platform}`}
        rows={platform === 'facebook' ? 5 : 4}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className={FIELD}
      />
    </label>
  );
}

/** A time for <input type="datetime-local"> in the viewer's own time zone. */
function localInputValue(ms) {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Optional "publish at". Empty means now. The hidden field carries an exact ISO time. */
function WhenField({ suggestedAt, value, onChange }) {
  const parsed = value ? new Date(value) : null;
  const iso = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : '';
  return (
    <div className="text-sm">
      <label htmlFor="publish-when" className="mb-1.5 block font-medium">
        When
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="publish-when"
          type="datetime-local"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${FIELD} max-w-64`}
        />
        <input type="hidden" name="publishAt" value={iso} />
        {value ? (
          <button type="button" onClick={() => onChange('')} className={BUTTON.ghost}>
            Publish now instead
          </button>
        ) : (
          suggestedAt && (
            <button type="button" onClick={() => onChange(localInputValue(Math.max(suggestedAt, Date.now() + 10 * 60_000)))} className={BUTTON.ghost}>
              Use the suggested time
            </button>
          )
        )}
      </div>
      <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">Leave empty to publish as soon as you approve.</p>
    </div>
  );
}

export function ReviewForms({ post, readiness }) {
  const [state, action] = useActionState(approveAndPublish, null);
  const [rejectState, reject] = useActionState(rejectPost, null);
  const [rejecting, setRejecting] = useState(false);
  const [when, setWhen] = useState('');
  const remaining = post.platforms.filter((platform) => post.results?.[platform]?.status !== 'published');

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <input type="hidden" name="id" value={post.id} />
        {post.platforms.map((platform) => (
          <CaptionField key={platform} post={post} platform={platform} />
        ))}
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Publish to</legend>
          <div className="flex flex-wrap gap-2">
            {remaining.map((platform) => (
              <label
                key={platform}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-300 px-3 py-1.5 text-sm has-[:checked]:border-orange-500 has-[:checked]:bg-orange-50 dark:border-stone-700 dark:has-[:checked]:bg-orange-950/40"
              >
                <input type="checkbox" name={`platform-${platform}`} defaultChecked={!readiness[platform]} className="accent-orange-600" />
                {LABELS[platform]}
                {readiness[platform] && <span className="text-xs text-amber-700 dark:text-amber-300">not connected</span>}
              </label>
            ))}
          </div>
        </fieldset>
        <WhenField suggestedAt={post.suggestedAt} value={when} onChange={setWhen} />
        <div className="flex flex-wrap items-center gap-3">
          <Submit pendingText={when ? 'Scheduling…' : 'Publishing, videos take a few minutes…'}>
            <Icon name="check" className="size-4" />
            {when ? 'Approve and schedule' : 'Approve and publish'}
          </Submit>
          {!rejecting && (
            <button type="button" onClick={() => setRejecting(true)} className={BUTTON.ghost}>
              Reject
            </button>
          )}
          <Message state={state} />
        </div>
      </form>

      {rejecting && (
        <form action={reject} className="space-y-3 rounded-xl bg-stone-100 p-4 dark:bg-stone-800/60">
          <input type="hidden" name="id" value={post.id} />
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">What should the Marketer change?</span>
            <input name="note" maxLength={1000} autoFocus className={FIELD} placeholder="Use Sinhala, shorter hook, show the POS screen" />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Submit kind="secondary" pendingText="Rejecting…">
              Reject post
            </Submit>
            <button type="button" onClick={() => setRejecting(false)} className={BUTTON.ghost}>
              Keep it
            </button>
            <Message state={rejectState} />
          </div>
        </form>
      )}
    </div>
  );
}

/** A post that is approved and waiting for its time. */
export function ScheduledForms({ post }) {
  const [nowState, now] = useActionState(publishNow, null);
  const [cancelState, cancel] = useActionState(cancelSchedule, null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <form action={now}>
        <input type="hidden" name="id" value={post.id} />
        <Submit pendingText="Publishing, videos take a few minutes…">
          <Icon name="send" className="size-4" />
          Publish now
        </Submit>
      </form>
      <form action={cancel}>
        <input type="hidden" name="id" value={post.id} />
        <Submit kind="secondary" pendingText="Cancelling…">
          Cancel schedule
        </Submit>
      </form>
      <Message state={nowState} />
      <Message state={cancelState} />
    </div>
  );
}
