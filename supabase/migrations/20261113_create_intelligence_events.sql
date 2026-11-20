-- Structured user activity for the first CPIE module (Intelligence Sharing).
create table if not exists public.intelligence_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in (
    'topic_studied',
    'note_saved',
    'pdf_saved',
    'subject_created',
    'file_uploaded'
  )),
  subject_id text,
  resource_id text,
  idempotency_key text not null,
  occurred_at timestamptz not null default timezone('utc'::text, now()),
  metadata jsonb not null default '{}'::jsonb,
  constraint intelligence_events_user_idempotency_unique unique (user_id, idempotency_key)
);

create index if not exists idx_intelligence_events_user_time
  on public.intelligence_events(user_id, occurred_at desc);

alter table public.intelligence_events enable row level security;

drop policy if exists "Users can view their own intelligence events" on public.intelligence_events;
create policy "Users can view their own intelligence events"
  on public.intelligence_events for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own intelligence events" on public.intelligence_events;
create policy "Users can insert their own intelligence events"
  on public.intelligence_events for insert
  with check (auth.uid() = user_id);
