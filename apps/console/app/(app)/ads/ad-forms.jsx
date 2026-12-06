'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { BUTTON, FIELD, Icon } from '../../ui';
import { approveAd, pauseAd, refreshAds, rejectAd } from './actions';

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

const money = (currency, amount) => `${currency} ${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export function ApproveForms({ proposal, limits, left, connected }) {
  const [state, action] = useActionState(approveAd, null);
  const [rejectState, reject] = useActionState(rejectAd, null);
  const [rejecting, setRejecting] = useState(false);
  const [daily, setDaily] = useState(String(proposal.budget?.daily ?? ''));
  const [days, setDays] = useState(String(proposal.budget?.days ?? ''));
  const pause = proposal.kind === 'pause';
  const total = Math.round(Number(daily) * Math.trunc(Number(days)) * 100) / 100;
  const over = !pause && (Number(daily) > limits.dailyCap || total > left);

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <input type="hidden" name="id" value={proposal.id} />
        {!pause && (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium">Per day ({limits.currency})</span>
              <input name="daily" type="number" min="1" step="any" inputMode="decimal" value={daily} onChange={(event) => setDaily(event.target.value)} className={FIELD} />
            </label>
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium">Days</span>
              <input name="days" type="number" min="1" max="30" step="1" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} className={FIELD} />
            </label>
            <div className="text-sm">
              <span className="mb-1.5 block font-medium">Most it can spend</span>
              <p className={`rounded-lg px-3 py-2 font-semibold tabular-nums ${over ? 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200' : 'bg-stone-100 dark:bg-stone-800'}`}>
                {Number.isFinite(total) && total > 0 ? money(limits.currency, total) : 'Enter a budget'}
              </p>
            </div>
          </div>
        )}
        {over && (
          <p className="text-sm text-red-700 dark:text-red-400">
            Over your caps: {money(limits.currency, limits.dailyCap)} a day per campaign, {money(limits.currency, left)} left this month.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Submit pendingText={pause ? 'Pausing…' : 'Creating the campaign…'}>
            <Icon name="check" className="size-4" />
            {pause ? 'Approve and pause' : proposal.status === 'failed' ? 'Try again' : 'Approve and launch'}
          </Submit>
          {!rejecting && (
            <button type="button" onClick={() => setRejecting(true)} className={BUTTON.ghost}>
              Reject
            </button>
          )}
          {!connected && <span className="text-xs text-amber-700 dark:text-amber-300">Ads are not connected yet</span>}
          <Message state={state} />
        </div>
      </form>

      {rejecting && (
        <form action={reject} className="space-y-3 rounded-xl bg-stone-100 p-4 dark:bg-stone-800/60">
          <input type="hidden" name="id" value={proposal.id} />
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">What should the Ads agent change?</span>
            <input name="note" maxLength={1000} autoFocus className={FIELD} placeholder="Colombo only, smaller budget, use the newer post" />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Submit kind="secondary" pendingText="Rejecting…">
              Reject proposal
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

export function PauseForm({ id }) {
  const [state, action] = useActionState(pauseAd, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <Submit kind="secondary" pendingText="Pausing…">
        Pause campaign
      </Submit>
      <Message state={state} />
    </form>
  );
}

export function RefreshButton() {
  const [state, action] = useActionState(refreshAds, null);
  return (
    <form action={action} className="flex items-center gap-3">
      <Message state={state} />
      <Submit kind="secondary" pendingText="Updating…">
        Update results
      </Submit>
    </form>
  );
}
