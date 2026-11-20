-- Active study-time tracking. All mutation is performed through authenticated RPCs
-- so browser clients cannot write arbitrary durations or another user's session.
create table if not exists public.study_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  section text not null check (section in ('ai_tutor', 'subject_library', 'skill_assessments')),
  subject_id text,
  started_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  active_seconds integer not null default 0 check (active_seconds >= 0),
  status text not null default 'active' check (status in ('active', 'paused', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  tracker_id uuid not null,
  lease_expires_at timestamptz
);

create index if not exists idx_study_sessions_user_started
  on public.study_sessions(user_id, started_at desc);

create index if not exists idx_study_sessions_user_section_started
  on public.study_sessions(user_id, section, started_at desc);

create index if not exists idx_study_sessions_active_lease
  on public.study_sessions(lease_expires_at)
  where status = 'active';

-- A user can only have one live session across tabs/sections at a time.
create unique index if not exists idx_study_sessions_one_active_per_user
  on public.study_sessions(user_id)
  where status = 'active';

alter table public.study_sessions enable row level security;

drop policy if exists "Users can view their own study sessions" on public.study_sessions;
drop policy if exists "Users can view their own study sessions" on public.study_sessions;
create policy "Users can view their own study sessions"
  on public.study_sessions for select
  using (auth.uid() = user_id);

-- Heartbeat receipt ledger gives each duration increment a durable idempotency key.
create table if not exists public.study_session_heartbeats (
  session_id uuid not null references public.study_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  heartbeat_id uuid not null,
  active_seconds smallint not null check (active_seconds between 1 and 15),
  active_from timestamptz not null,
  active_until timestamptz not null,
  check (active_until > active_from),
  check (active_until - active_from <= interval '15 seconds'),
  created_at timestamptz not null default now(),
  primary key (session_id, heartbeat_id)
);

create index if not exists idx_study_session_heartbeats_user_created
  on public.study_session_heartbeats(user_id, created_at desc);

create index if not exists idx_study_session_heartbeats_user_interval
  on public.study_session_heartbeats(user_id, active_from, active_until);

alter table public.study_session_heartbeats enable row level security;

drop policy if exists "Users can view their own study session heartbeats"
  on public.study_session_heartbeats;
drop policy if exists "Users can view their own study session heartbeats" on public.study_session_heartbeats;
create policy "Users can view their own study session heartbeats"
  on public.study_session_heartbeats for select
  using (auth.uid() = user_id);

grant select on public.study_sessions to authenticated;
grant select on public.study_session_heartbeats to authenticated;

create or replace function public.begin_study_session(
  p_session_id uuid,
  p_tracker_id uuid,
  p_section text,
  p_subject_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.study_sessions%rowtype;
  v_other public.study_sessions%rowtype;
  v_has_session boolean := false;
  v_now timestamptz := clock_timestamp();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_session_id is null or p_tracker_id is null then
    raise exception 'Session and tracker IDs are required' using errcode = '22023';
  end if;
  if p_section not in ('ai_tutor', 'subject_library', 'skill_assessments') then
    raise exception 'Invalid study section' using errcode = '22023';
  end if;

  -- Serialize session claims per user to prevent two tabs winning concurrently.
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select * into v_session
  from public.study_sessions
  where id = p_session_id
  for update;

  if found then
    if v_session.user_id <> v_user_id then
      raise exception 'Study session is not owned by this tracker' using errcode = '42501';
    end if;
    if v_session.tracker_id <> p_tracker_id
       and v_session.status = 'active'
       and v_session.lease_expires_at is not null
       and v_session.lease_expires_at > v_now then
      raise exception 'Another tab currently owns the active study session' using errcode = '55P03';
    end if;
    v_has_session := true;
  end if;

  if v_has_session and v_session.status = 'completed' then
    raise exception 'Completed study sessions cannot be resumed' using errcode = '55000';
  end if;

  select * into v_other
  from public.study_sessions
  where user_id = v_user_id
    and status = 'active'
    and id <> case when v_has_session then v_session.id else p_session_id end
  for update;

  if found then
    if v_other.lease_expires_at is not null and v_other.lease_expires_at > v_now then
      raise exception 'Another tab owns the active study session' using errcode = '55P03';
    end if;

    update public.study_sessions
    set status = 'paused', lease_expires_at = null, updated_at = v_now
    where id = v_other.id;
  end if;

  if v_has_session then
    update public.study_sessions
    set section = p_section,
        subject_id = p_subject_id,
        tracker_id = p_tracker_id,
        status = 'active',
        last_active_at = v_now,
        lease_expires_at = v_now + interval '45 seconds',
        updated_at = v_now
    where id = v_session.id;
    return v_session.id;
  end if;

  insert into public.study_sessions (
    id, user_id, section, subject_id, started_at, last_active_at,
    active_seconds, status, created_at, updated_at, tracker_id, lease_expires_at
  ) values (
    p_session_id, v_user_id, p_section, p_subject_id, v_now, v_now,
    0, 'active', v_now, v_now, p_tracker_id, v_now + interval '45 seconds'
  );

  return p_session_id;
end;
$$;

create or replace function public.record_study_session_heartbeat(
  p_session_id uuid,
  p_tracker_id uuid,
  p_heartbeat_id uuid,
  p_active_from timestamptz,
  p_active_until timestamptz,
  p_active_seconds integer
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.study_sessions%rowtype;
  v_other_active boolean;
  v_overlapping_interval boolean;
  v_inserted uuid;
  v_now timestamptz := clock_timestamp();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_heartbeat_id is null
     or p_active_seconds < 1
     or p_active_seconds > 15
     or p_active_from is null
     or p_active_until is null
     or p_active_until <= p_active_from
     or p_active_until - p_active_from > interval '15 seconds'
     or abs(extract(epoch from (p_active_until - p_active_from)) - p_active_seconds) > 0.05
     or p_active_until > v_now + interval '5 seconds' then
    raise exception 'Invalid or oversized active-time heartbeat' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select * into v_session
  from public.study_sessions
  where id = p_session_id
    and user_id = v_user_id
    and tracker_id = p_tracker_id
  for update;

  if not found or v_session.status = 'completed' then
    return 'inactive';
  end if;

  if v_session.status = 'paused' then
    select exists (
      select 1 from public.study_sessions
      where user_id = v_user_id
        and status = 'active'
        and tracker_id <> p_tracker_id
    ) into v_other_active;
    if v_other_active then
      return 'busy';
    end if;
  end if;

  select exists (
    select 1 from public.study_session_heartbeats
    where user_id = v_user_id
      and active_from < p_active_until
      and active_until > p_active_from
  ) into v_overlapping_interval;
  if v_overlapping_interval then
    return 'duplicate';
  end if;

  insert into public.study_session_heartbeats (
    session_id, user_id, heartbeat_id, active_seconds,
    active_from, active_until, created_at
  ) values (
    p_session_id, v_user_id, p_heartbeat_id, p_active_seconds,
    p_active_from, p_active_until, v_now
  )
  on conflict (session_id, heartbeat_id) do nothing
  returning heartbeat_id into v_inserted;

  if v_inserted is null then
    return 'duplicate';
  end if;

  update public.study_sessions
  set active_seconds = active_seconds + p_active_seconds,
      last_active_at = case when status = 'active' then v_now else last_active_at end,
      lease_expires_at = case
        when status = 'active' then v_now + interval '45 seconds'
        else lease_expires_at
      end,
      updated_at = v_now
  where id = p_session_id and user_id = v_user_id;

  return 'accepted';
end;
$$;

create or replace function public.pause_study_session(
  p_session_id uuid,
  p_tracker_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.study_sessions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select * into v_session
  from public.study_sessions
  where id = p_session_id and user_id = v_user_id and tracker_id = p_tracker_id
  for update;

  if not found then return false; end if;
  if v_session.status = 'completed' or v_session.status = 'paused' then return true; end if;

  update public.study_sessions
  set status = 'paused', lease_expires_at = null, updated_at = v_now
  where id = p_session_id and user_id = v_user_id;

  return true;
end;
$$;

create or replace function public.complete_study_session(
  p_session_id uuid,
  p_tracker_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.study_sessions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select * into v_session
  from public.study_sessions
  where id = p_session_id and user_id = v_user_id and tracker_id = p_tracker_id
  for update;

  if not found then return false; end if;
  if v_session.status = 'completed' then return true; end if;

  update public.study_sessions
  set status = 'completed', last_active_at = v_now, lease_expires_at = null, updated_at = v_now
  where id = p_session_id and user_id = v_user_id;

  return true;
end;
$$;

revoke all on function public.begin_study_session(uuid, uuid, text, text) from public, anon;
revoke all on function public.record_study_session_heartbeat(uuid, uuid, uuid, timestamptz, timestamptz, integer) from public, anon;
revoke all on function public.pause_study_session(uuid, uuid) from public, anon;
revoke all on function public.complete_study_session(uuid, uuid) from public, anon;

grant execute on function public.begin_study_session(uuid, uuid, text, text) to authenticated;
grant execute on function public.record_study_session_heartbeat(uuid, uuid, uuid, timestamptz, timestamptz, integer) to authenticated;
grant execute on function public.pause_study_session(uuid, uuid) to authenticated;
grant execute on function public.complete_study_session(uuid, uuid) to authenticated;
