'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TEAM, crewBySection } from '../../lib/team.mjs';
import { signOut } from '../login/actions';
import { Avatar, BrandMark, Icon, Wordmark } from '../ui';
import { shellStatus } from './shell-actions';

const NAV = [
  { href: '/', label: 'Board', icon: 'board', match: (path) => path === '/' },
  { href: '/activity', label: 'Activity', icon: 'activity', count: 'working', match: (path) => path.startsWith('/activity') },
  { href: '/team', label: 'Team', icon: 'team', match: (path) => path.startsWith('/team') },
  { href: '/chat/lead', label: 'Chat', icon: 'chat', match: (path) => path.startsWith('/chat') },
  { href: '/content', label: 'Content', icon: 'content', count: 'pending', match: (path) => path.startsWith('/content') },
  { href: '/ads', label: 'Ads', icon: 'ads', count: 'ads', match: (path) => path.startsWith('/ads') },
  { href: '/inbox', label: 'Inbox', icon: 'inbox', count: 'inbox', match: (path) => path.startsWith('/inbox') },
];

function NavLinks({ pathname, counts, compact }) {
  return NAV.map((item) => {
    const active = item.match(pathname);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? 'page' : undefined}
        className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
          active
            ? 'bg-brand-ink text-white shadow-[inset_3px_0_0_var(--color-brand-orange)] dark:bg-white dark:text-brand-ink'
            : 'text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-white'
        }`}
      >
        <Icon name={item.icon} className={compact ? 'size-4' : 'size-5'} />
        {item.label}
        {item.count && counts?.[item.count] > 0 && (
          <span className="ml-auto rounded-full bg-brand-orange px-1.5 text-xs font-semibold tabular-nums text-brand-ink">{counts[item.count]}</span>
        )}
      </Link>
    );
  });
}

export function Shell({ initial, children }) {
  const pathname = usePathname();
  const [status, setStatus] = useState(initial);

  // Keep presence and the approval count fresh while the console is open.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const next = await shellStatus().catch(() => null);
      if (alive && next) setStatus(next);
    };
    const timer = setInterval(tick, 15_000);
    tick();
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [pathname]);

  const working = TEAM.filter((agent) => status?.busy?.[agent.id]).length;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="hidden border-r border-stone-200 bg-stone-100/60 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col dark:border-stone-800 dark:bg-stone-900/40">
        <Link href="/" className="flex items-center gap-3 px-5 pb-6 pt-6 text-brand-ink dark:text-white" aria-label="Zyqentra Labs, board">
          <BrandMark className="h-8 w-auto shrink-0" />
          <Wordmark className="h-[1.6rem] w-auto" />
        </Link>
        {/* Menu and crew scroll together, so the gateway status and sign-out stay in view on short screens. */}
        <div className="min-h-0 flex-1 overflow-y-auto pb-4">
          <nav aria-label="Main" className="space-y-1 px-3">
            <NavLinks pathname={pathname} counts={status} />
          </nav>

          <section aria-labelledby="crew-heading" className="mt-6 px-3">
            <div className="flex items-baseline justify-between px-3 pb-2">
              <h2 id="crew-heading" className="text-sm font-semibold text-stone-500 dark:text-stone-400">
                Your crew
              </h2>
              <span className="text-xs tabular-nums text-stone-500 dark:text-stone-400">
                {working > 0 ? `${working} working` : 'all idle'}
              </span>
            </div>
            {crewBySection().map((section) => (
              <div key={section.id} role="group" aria-labelledby={`crew-${section.id}`} className="mt-1 first:mt-0">
                <h3
                  id={`crew-${section.id}`}
                  className="px-3 pb-0.5 pt-2 text-xs font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500"
                >
                  {section.label}
                </h3>
                <ul className="space-y-0.5">
                  {section.agents.map((agent) => {
                    const active = pathname === `/chat/${agent.id}`;
                    return (
                      <li key={agent.id}>
                        <Link
                          href={`/chat/${agent.id}`}
                          aria-current={active ? 'page' : undefined}
                          className={`flex items-center gap-3 rounded-lg px-3 py-1.5 ${
                            active ? 'bg-white shadow-sm dark:bg-stone-800' : 'hover:bg-stone-200/70 dark:hover:bg-stone-800/70'
                          }`}
                        >
                          <Avatar agent={agent} size="sm" busy={Boolean(status?.busy?.[agent.id])} />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{agent.name}</span>
                            <span className="block truncate text-xs text-stone-500 dark:text-stone-400">{agent.role}</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        </div>

        <div className="shrink-0 space-y-1 border-t border-stone-200 px-3 py-4 dark:border-stone-800">
          <p className="flex items-center gap-2 px-3 py-1 text-xs text-stone-500 dark:text-stone-400">
            <span className={`size-2 rounded-full ${status?.gatewayOk ? 'bg-emerald-500' : 'bg-red-500'}`} />
            {status?.gatewayOk ? 'Gateway connected' : 'Gateway not answering'}
          </p>
          <form action={signOut}>
            <button className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-white">
              <Icon name="logout" className="size-5" />
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <div className="min-w-0">
        <div className="sticky top-0 z-10 border-b border-stone-200 bg-stone-50/90 backdrop-blur lg:hidden dark:border-stone-800 dark:bg-stone-950/90">
          <div className="flex items-center justify-between px-4 py-3">
            <Link href="/" className="flex items-center gap-2.5 text-brand-ink dark:text-white" aria-label="Zyqentra Labs, board">
              <BrandMark className="h-6 w-auto shrink-0" />
              <Wordmark className="h-5 w-auto" />
            </Link>
            <form action={signOut}>
              <button className="rounded-lg p-2 text-stone-600 hover:bg-stone-200 dark:text-stone-300 dark:hover:bg-stone-800" aria-label="Sign out">
                <Icon name="logout" className="size-5" />
              </button>
            </form>
          </div>
          <nav aria-label="Main" className="relative flex gap-1 overflow-x-auto px-3 pb-3">
            <NavLinks pathname={pathname} counts={status} compact />
          </nav>
        </div>
        {children}
      </div>
    </div>
  );
}
