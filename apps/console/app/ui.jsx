// Small shared UI pieces. No hooks here, so server and client components can both use them.

export { BrandLockup, BrandMark, Monogram, Wordmark } from './brand';

export const BUTTON = {
  primary:
    'inline-flex items-center justify-center gap-2 rounded-lg bg-brand-orange px-3.5 py-2 text-sm font-semibold text-brand-ink shadow-sm hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-60',
  secondary:
    'inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800',
  ghost:
    'inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-white',
};

export const FIELD =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-500';

export const PANEL = 'rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900';

const ICONS = {
  board: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z',
  activity: 'M3 12h4l2.5-6 5 12 2.5-6H21',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.8c1.9.6 3.2 2.4 3.5 5.2',
  chat: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-5 4z',
  content: 'M4 5h16v14H4zM4 15l4.5-4.5 4 4L15 12l5 5M15.5 9.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  ads: 'M4 10v4h3l7 4V6l-7 4zM17.5 9.5a3.5 3.5 0 0 1 0 5M7 14l1.5 5',
  inbox: 'M4 13l2.5-8h11L20 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 13h4.5l1 2.5h5l1-2.5H20',
  plus: 'M12 5v14M5 12h14',
  send: 'M5 12l14-7-5 14-2.5-5.5zM11.5 13.5L19 5',
  play: 'M7 5l12 7-12 7z',
  logout: 'M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15M10 8l-4 4 4 4M6 12h10',
  external: 'M14 5h5v5M19 5l-8 8M17 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 8v5M12 16.5v.5M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
};

export function Icon({ name, className = 'size-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** An agent's face: its emoji on its identity tint, with an optional presence dot. */
export function Avatar({ agent, size = 'md', busy }) {
  const sizes = { sm: 'size-7 text-sm', md: 'size-10 text-lg', lg: 'size-12 text-2xl' };
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${sizes[size]} ${agent?.tint ?? 'bg-stone-100 dark:bg-stone-800'}`}>
      <span aria-hidden>{agent?.emoji ?? '🤖'}</span>
      {busy !== undefined && <PresenceDot busy={busy} className="absolute -bottom-0.5 -right-0.5" />}
    </span>
  );
}

export function PresenceDot({ busy, className = '' }) {
  return (
    <span className={`flex size-3 rounded-full ring-2 ring-white dark:ring-stone-900 ${className}`}>
      {busy && <span className="absolute inline-flex size-3 animate-ping rounded-full bg-emerald-400 opacity-60" />}
      <span className={`relative inline-flex size-3 rounded-full ${busy ? 'bg-emerald-500' : 'bg-stone-300 dark:bg-stone-600'}`} />
      <span className="sr-only">{busy ? 'Working' : 'Idle'}</span>
    </span>
  );
}

export function PageHeader({ title, description, children }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 px-4 pb-5 pt-6 dark:border-stone-800 sm:px-8">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Notice({ tone = 'warning', title, children }) {
  const tones = {
    warning: 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100',
    error: 'border-red-300 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100',
  };
  return (
    <section role={tone === 'error' ? 'alert' : undefined} className={`flex gap-3 rounded-xl border p-4 text-sm ${tones[tone]}`}>
      <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
      <div className="space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className="space-y-1 opacity-90">{children}</div>
      </div>
    </section>
  );
}

export function GatewayError({ error }) {
  return (
    <Notice tone="error" title="The team’s gateway is not answering">
      <p>{error}</p>
      <p>It takes about a minute to start. If this stays, check that OPENCLAW_GATEWAY_URL and OPENCLAW_GATEWAY_TOKEN are set for the console.</p>
    </Notice>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="rounded-2xl border border-dashed border-stone-300 px-6 py-10 text-center dark:border-stone-700">
      <p className="font-semibold">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-stone-500 dark:text-stone-400">{children}</div>}
    </div>
  );
}
