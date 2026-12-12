-- ZyoraERP leads from WhatsApp, filled by the meta-webhook Edge Function's lead questions
-- (deploy/supabase/functions/meta-webhook/lead-flow.ts). One row per customer number.
-- Run this in the Supabase SQL editor, after meta-webhook-events.sql. It is safe to run again,
-- which is how an existing table gets columns added later (such as lang).

create table if not exists public.whatsapp_leads (
  id bigint generated always as identity primary key,
  wa_id text not null unique,
  profile_name text,
  source text not null default 'direct',
  ad_id text,
  ctwa_clid text,
  step text not null default 'shop_type'
    check (step in ('shop_type', 'shop_name', 'outlets', 'billing_users', 'city', 'need', 'next_step', 'demo_slot', 'done', 'human')),
  status text not null default 'new'
    check (status in ('new', 'qualified', 'demo_booked', 'trial_started', 'paid', 'lost', 'needs_human')),
  shop_type text,
  shop_name text,
  outlets text,
  billing_users text,
  city text,
  need text,
  next_step text,
  demo_slot text,
  unclear_count integer not null default 0,
  last_wamid text,
  first_message_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Language of the chat: si = Singlish (default), ta = Tamil. Safe to run again on an existing table.
alter table public.whatsapp_leads add column if not exists lang text not null default 'si';
do $$ begin
  alter table public.whatsapp_leads add constraint whatsapp_leads_lang_check check (lang in ('si', 'ta'));
exception when duplicate_object then null;
end $$;

create index if not exists whatsapp_leads_status_idx on public.whatsapp_leads (status, last_message_at desc);

-- Locked like the other tables: only the service role (the Edge Function and the console) can use it.
alter table public.whatsapp_leads enable row level security;
revoke all on table public.whatsapp_leads from anon, authenticated;

comment on table public.whatsapp_leads is
  'ZyoraERP WhatsApp leads and their answers to the lead questions. Service role only.';

-- The lead questions send replies, so the receiver needs the WhatsApp access token.
-- whatsapp-inbox.cmd --lead-bot copies it here from deploy/publishing.env; --lead-bot-off clears it.
alter table public.meta_webhook_settings add column if not exists whatsapp_access_token text;
