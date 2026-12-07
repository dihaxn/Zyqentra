'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { teamMember } from '../../../lib/team.mjs';
import { Avatar, Icon } from '../../ui';
import { refreshChat, sendChat } from './actions';

function timeOf(at) {
  if (!Number.isFinite(at)) return '';
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function Message({ item, agent }) {
  if (item.kind === 'activity') {
    return <p className="mx-auto max-w-md text-center text-xs text-stone-500 dark:text-stone-400">{item.text}</p>;
  }
  if (item.kind === 'error') {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
        <p className="break-words">{item.text}</p>
      </div>
    );
  }
  if (item.kind === 'handoff') {
    const sender = teamMember(item.from);
    return (
      <div className="mx-auto w-full max-w-xl rounded-xl border border-stone-200 bg-stone-100 px-4 py-3 text-sm dark:border-stone-800 dark:bg-stone-900">
        <p className="mb-1 text-xs font-medium text-stone-500 dark:text-stone-400">
          Task from {sender?.name ?? 'another agent'}, {timeOf(item.at)}
        </p>
        <p className="whitespace-pre-wrap break-words text-stone-800 dark:text-stone-200">{item.text}</p>
      </div>
    );
  }
  if (item.kind === 'user') {
    return (
      <div className="ml-auto w-fit max-w-[85%] sm:max-w-[70%]">
        <div className="rounded-2xl rounded-br-md bg-brand-orange px-4 py-2.5 text-sm leading-relaxed text-brand-ink">
          <p className="whitespace-pre-wrap break-words">{item.text}</p>
        </div>
        <p className="mt-1 text-right text-xs text-stone-400">{timeOf(item.at)}</p>
      </div>
    );
  }
  return (
    <div className="flex w-fit max-w-[92%] gap-3 sm:max-w-[78%]">
      <Avatar agent={agent} size="sm" />
      <div className="min-w-0">
        <div className="rounded-2xl rounded-tl-md border border-stone-200 bg-white px-4 py-2.5 text-sm leading-relaxed dark:border-stone-800 dark:bg-stone-900">
          <p className="whitespace-pre-wrap break-words">{item.text}</p>
        </div>
        <p className="mt-1 text-xs text-stone-400">
          {agent.name}, {timeOf(item.at)}
        </p>
      </div>
    </div>
  );
}

export function ChatPanel({ agent, initial }) {
  const [items, setItems] = useState(initial.items);
  const [busy, setBusy] = useState(initial.busy);
  const [waitUntil, setWaitUntil] = useState(initial.pollUntil ?? 0);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState(null);
  // The message just sent, shown until the Gateway's history includes it.
  const [outgoing, setOutgoing] = useState(null);
  const [pending, startTransition] = useTransition();
  const bottom = useRef(null);
  const input = useRef(null);

  const refresh = useCallback(async () => {
    const result = await refreshChat(agent.id);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setItems(result.items);
    setBusy(result.busy);
    setOutgoing((current) =>
      current && result.items.some((item) => item.kind === 'user' && item.text === current.text && item.at >= current.at - 60_000)
        ? null
        : current,
    );
  }, [agent.id]);

  // Poll while the agent works, and for a while after sending (runs can take a moment to start).
  useEffect(() => {
    if (!busy && Date.now() > waitUntil) return undefined;
    const timer = setInterval(() => {
      refresh();
      if (!busy && Date.now() > waitUntil) clearInterval(timer);
    }, 2500);
    return () => clearInterval(timer);
  }, [busy, waitUntil, refresh]);

  const shown = outgoing ? [...items, outgoing] : items;

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [shown.length, busy]);

  function send(text) {
    const value = text.trim();
    if (!value || pending) return;
    setMessage(null);
    startTransition(async () => {
      const result = await sendChat(agent.id, value);
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      setDraft('');
      setOutgoing({ id: `local-${Date.now()}`, kind: 'user', text: value, at: Date.now() });
      setWaitUntil(Date.now() + 180_000);
      setBusy(true);
    });
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex-1 space-y-5 px-4 py-6 sm:px-8" aria-live="polite">
        {shown.length === 0 && (
          <div className="mx-auto max-w-lg py-10 text-center">
            <div className="flex justify-center">
              <Avatar agent={agent} size="lg" />
            </div>
            <h2 className="mt-4 text-lg font-semibold">Start a conversation with {agent.name}</h2>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{agent.summary}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {agent.starters.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => {
                    setDraft(starter);
                    input.current?.focus();
                  }}
                  className="rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-sm hover:border-orange-400 hover:bg-orange-50 dark:border-stone-700 dark:bg-stone-900 dark:hover:border-orange-500 dark:hover:bg-orange-950/40"
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        )}
        {shown.map((item) => (
          <Message key={item.id} item={item} agent={agent} />
        ))}
        {busy && (
          <div className="flex items-center gap-3" role="status">
            <Avatar agent={agent} size="sm" />
            <span className="flex gap-1 rounded-2xl rounded-tl-md border border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-stone-900">
              <span className="size-1.5 animate-bounce rounded-full bg-stone-400 [animation-delay:-0.3s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-stone-400 [animation-delay:-0.15s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-stone-400" />
              <span className="sr-only">{agent.name} is working</span>
            </span>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          send(draft);
        }}
        className="sticky bottom-0 border-t border-stone-200 bg-stone-50/95 px-4 py-4 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95 sm:px-8"
      >
        {message && (
          <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-400">
            {message}
          </p>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-stone-300 bg-white p-2 focus-within:border-orange-500 focus-within:ring-2 focus-within:ring-orange-500/30 dark:border-stone-700 dark:bg-stone-900">
          <label htmlFor="chat-input" className="sr-only">
            Message {agent.name}
          </label>
          <textarea
            id="chat-input"
            ref={input}
            rows={1}
            value={draft}
            maxLength={8000}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                send(draft);
              }
            }}
            placeholder={`Message ${agent.name}`}
            className="field-sizing-content max-h-48 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm focus:outline-none"
          />
          <button
            disabled={pending || draft.trim() === ''}
            aria-label={pending ? 'Sending' : 'Send'}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-orange text-brand-ink hover:bg-orange-400 disabled:bg-stone-200 disabled:text-stone-400 dark:disabled:bg-stone-800 dark:disabled:text-stone-500"
          >
            <Icon name="send" className="size-5" />
          </button>
        </div>
        <p className="mt-2 hidden text-xs text-stone-400 sm:block">Enter to send, Shift+Enter for a new line.</p>
      </form>
    </div>
  );
}
