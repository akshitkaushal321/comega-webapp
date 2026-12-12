-- Persistent SISM memory.
--
-- Three user-scoped tables: preferences, explicitly consented facts and
-- conversation summaries. Every table is protected by RLS keyed on auth.uid().
--
-- Per AGENTS.md this file lives outside `supabase/migrations/`; apply it in the
-- Supabase SQL Editor (or through Lovable).

create table if not exists public.sism_memory_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

create table if not exists public.sism_memory_facts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value text not null,
  source text not null default 'explicit' check (source = 'explicit'),
  consent_at timestamptz not null default timezone('utc'::text, now()),
  confirmed_at timestamptz,
  created_at timestamptz not null default timezone('utc'::text, now()),
  expires_at timestamptz
);

create index if not exists idx_sism_memory_facts_user_created
  on public.sism_memory_facts(user_id, created_at asc);

create table if not exists public.sism_conversation_summaries (
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id text not null,
  summary text not null,
  updated_at timestamptz not null default timezone('utc'::text, now()),
  primary key (user_id, conversation_id)
);

alter table public.sism_memory_preferences enable row level security;
alter table public.sism_memory_facts enable row level security;
alter table public.sism_conversation_summaries enable row level security;

drop policy if exists "Users manage their own memory preferences" on public.sism_memory_preferences;
create policy "Users manage their own memory preferences"
  on public.sism_memory_preferences for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage their own memory facts" on public.sism_memory_facts;
create policy "Users manage their own memory facts"
  on public.sism_memory_facts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage their own conversation summaries" on public.sism_conversation_summaries;
create policy "Users manage their own conversation summaries"
  on public.sism_conversation_summaries for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.sism_memory_preferences to authenticated;
grant select, insert, update, delete on public.sism_memory_facts to authenticated;
grant select, insert, update, delete on public.sism_conversation_summaries to authenticated;
