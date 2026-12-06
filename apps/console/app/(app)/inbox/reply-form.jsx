'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { BUTTON, FIELD, Icon } from '../../ui';
import { markConversationHandled, sendInboxReply } from './actions';

/** New customer messages and fresh drafts appear without a manual reload. */
export function AutoRefresh({ seconds = 10 }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}

function Submit({ children, pendingText, kind = 'primary', disabled }) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending || disabled} className={BUTTON[kind]}>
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

/**
 * The reply box. It starts with the agent's draft; once you type, your text stays even when a
 * newer draft arrives. The page gives it a new key after every sent message, which empties it.
 * `waiting` is false when the customer already has an answer.
 */
export function ReplyForm({ threadId, replyTo, draftText, limit, blocked, waiting }) {
  const [state, action] = useActionState(sendInboxReply, null);
  const [handledState, handled] = useActionState(markConversationHandled, null);
  const [typed, setTyped] = useState(null);
  const text = typed ?? draftText ?? '';
  const over = text.length > limit;

  return (
    <div className="space-y-3">
      <form action={action} className="space-y-3">
        <input type="hidden" name="id" value={threadId} />
        <input type="hidden" name="replyTo" value={waiting ? replyTo : ''} />
        <label className="block text-sm">
          <span className="mb-1.5 flex items-baseline justify-between">
            <span className="font-medium">{draftText && typed === null ? 'Draft reply, edit it if you like' : 'Your reply'}</span>
            <span className={`text-xs tabular-nums ${over ? 'text-red-600' : 'text-stone-400'}`}>
              {text.length} / {limit}
            </span>
          </span>
          <textarea
            name="text"
            rows={5}
            value={text}
            disabled={Boolean(blocked)}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={blocked ? '' : 'Write a reply to the customer'}
            className={FIELD}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Submit pendingText="Sending…" disabled={Boolean(blocked) || over || text.trim() === ''}>
            <Icon name="send" className="size-4" />
            Send reply
          </Submit>
          {draftText && typed !== null && typed !== draftText && (
            <button type="button" onClick={() => setTyped(null)} className={BUTTON.ghost}>
              Back to the draft
            </button>
          )}
          <Message state={state} />
        </div>
      </form>
      {waiting && (
        <form action={handled} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="id" value={threadId} />
          <Submit kind="ghost" pendingText="Saving…">
            <Icon name="check" className="size-4" />
            No reply needed
          </Submit>
          <Message state={handledState} />
        </form>
      )}
    </div>
  );
}
