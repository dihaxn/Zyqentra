'use client';

import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { COLUMNS } from '../../lib/board.mjs';
import { TEAM } from '../../lib/team.mjs';
import { BUTTON, FIELD, Icon, PageHeader } from '../ui';
import { createCard, dispatchReady, moveCard } from './actions';

function SubmitButton({ children, pendingText, kind = 'primary' }) {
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

function NewCardForm({ onDone }) {
  const [state, action] = useActionState(createCard, null);
  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">
        <span className="mb-1.5 block font-medium">What needs doing?</span>
        <input name="title" required maxLength={200} autoFocus className={FIELD} placeholder="Launch a ZyoraERP billing reel for shop owners" />
      </label>
      <label className="text-sm">
        <span className="mb-1.5 block font-medium">Assign to</span>
        <select name="agentId" defaultValue="" className={FIELD}>
          <option value="">Nobody yet</option>
          {TEAM.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.emoji} {agent.name}, {agent.role.toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-4">
        <label className="text-sm">
          <span className="mb-1.5 block font-medium">Column</span>
          <select name="status" defaultValue="todo" className={FIELD}>
            {COLUMNS.map((column) => (
              <option key={column.status} value={column.status}>
                {column.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1.5 block font-medium">Priority</span>
          <select name="priority" defaultValue="normal" className={FIELD}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </label>
      </div>
      <label className="text-sm">
        <span className="mb-1.5 block font-medium">Labels</span>
        <input name="labels" className={FIELD} placeholder="marketing, tiktok" />
      </label>
      <label className="text-sm">
        <span className="mb-1.5 block font-medium">GitHub issue or PR link</span>
        <input name="sourceUrl" type="url" className={FIELD} placeholder="https://github.com/dihaxn/Zyora-erp/issues/12" />
      </label>
      <label className="text-sm sm:col-span-2">
        <span className="mb-1.5 block font-medium">Notes</span>
        <textarea name="notes" rows={3} className={FIELD} placeholder="What, why, and how we will know it is done." />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton pendingText="Adding…">Add card</SubmitButton>
        <button type="button" onClick={onDone} className={BUTTON.ghost}>
          Cancel
        </button>
        <Message state={state} />
      </div>
    </form>
  );
}

function DispatchButton() {
  const [state, action] = useActionState(dispatchReady, null);
  return (
    <form action={action} className="flex items-center gap-3">
      <Message state={state} />
      <SubmitButton kind="secondary" pendingText="Starting…">
        <Icon name="play" className="size-4" />
        Start ready cards
      </SubmitButton>
    </form>
  );
}

export function BoardHeader({ description, canEdit }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Board" description={description}>
        {canEdit && <DispatchButton />}
        {canEdit && (
          <button type="button" onClick={() => setAdding((open) => !open)} aria-expanded={adding} className={BUTTON.primary}>
            <Icon name="plus" className="size-4" />
            New card
          </button>
        )}
      </PageHeader>
      {adding && (
        <section aria-label="New card" className="border-b border-stone-200 bg-white px-4 py-6 dark:border-stone-800 dark:bg-stone-900 sm:px-8">
          <div className="max-w-3xl">
            <NewCardForm onDone={() => setAdding(false)} />
          </div>
        </section>
      )}
    </>
  );
}

export function MoveCardForm({ id, status, title }) {
  return (
    <form action={moveCard}>
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={`move-${id}`}>
        Move “{title}” to
      </label>
      <select
        id={`move-${id}`}
        name="status"
        defaultValue={status === 'scheduled' ? 'todo' : status}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="rounded-md border-0 bg-transparent py-0.5 pl-1 pr-6 text-xs text-stone-500 hover:bg-stone-100 focus:ring-2 focus:ring-orange-500/40 dark:text-stone-400 dark:hover:bg-stone-800"
      >
        {COLUMNS.map((column) => (
          <option key={column.status} value={column.status}>
            {column.label}
          </option>
        ))}
      </select>
    </form>
  );
}
