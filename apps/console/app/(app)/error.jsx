'use client';

import { BUTTON, Notice } from '../ui';

export default function PageError({ error, reset }) {
  return (
    <main className="px-4 py-10 sm:px-8">
      <div className="max-w-lg space-y-4">
        <Notice tone="error" title="That did not work">
          <p>{error?.message || 'The console could not finish that change.'} Nothing else was changed.</p>
        </Notice>
        <button onClick={() => reset()} className={BUTTON.secondary}>
          Try again
        </button>
      </div>
    </main>
  );
}
