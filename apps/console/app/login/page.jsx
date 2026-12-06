'use client';

import { useActionState } from 'react';
import { TEAM } from '../../lib/team.mjs';
import { Avatar, BUTTON, BrandMark, FIELD, Wordmark } from '../ui';
import { signIn } from './actions';

export default function LoginPage() {
  const [state, action, pending] = useActionState(signIn, null);
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-4 text-brand-ink dark:text-white">
          <BrandMark className="h-14 w-auto shrink-0" />
          <Wordmark className="h-9 w-auto" />
        </div>
        <h1 className="mt-8 text-xl font-semibold">Sign in to your crew</h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">Your AI team for marketing, product and QA.</p>
        <div className="mt-4 flex -space-x-2" aria-hidden>
          {TEAM.map((agent) => (
            <span key={agent.id} className="rounded-full ring-2 ring-stone-50 dark:ring-stone-950">
              <Avatar agent={agent} size="md" />
            </span>
          ))}
        </div>
        <form action={action} className="mt-8 space-y-4">
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">Team password</span>
            <input name="password" type="password" required autoComplete="current-password" autoFocus className={FIELD} />
          </label>
          {state?.message && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {state.message}
            </p>
          )}
          <button disabled={pending} className={`${BUTTON.primary} w-full`}>
            {pending ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  );
}
