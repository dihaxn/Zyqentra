-- Holding table for Meta message webhooks (Messenger, Instagram, WhatsApp).
-- The meta-webhook Edge Function inserts one row per signed event; the Zyqentra console reads
-- the rows with the service role key every 30 seconds and deletes them once they are saved.
-- Run this once in the Supabase SQL editor.

create table if not exists public.meta_webhook_events (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  body jsonb not null
);

-- Row level security with no policies: the public (anon) and signed-in (authenticated) keys can
-- read and write nothing. Only the service role, which bypasses RLS, can use the table.
alter table public.meta_webhook_events enable row level security;
revoke all on table public.meta_webhook_events from anon, authenticated;

comment on table public.meta_webhook_events is
  'Customer messages waiting for the Zyqentra console to fetch them. Rows are deleted after pickup.';
