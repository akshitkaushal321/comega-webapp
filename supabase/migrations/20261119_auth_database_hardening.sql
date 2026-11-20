-- Migration: private study storage + persistent assessment data
-- Safe to re-run: every object is created with IF NOT EXISTS and every policy
-- is dropped before creation (Postgres has no CREATE POLICY IF NOT EXISTS).

-- ── 1. Make uploaded study files private ──────────────────────────────────
-- The original migration created this bucket as public; user study material
-- must only be reachable through signed URLs generated for its owner.
insert into storage.buckets (id, name, public)
values ('study-files', 'study-files', false)
on conflict (id) do update set public = false;

-- ── 2. Quiz attempts ──────────────────────────────────────────────────────
create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id text not null,
  assessment_id text not null,
  score numeric not null default 0,
  total_questions integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  completed_at timestamptz not null default now()
);
create index if not exists idx_quiz_attempts_user_subject
  on public.quiz_attempts(user_id, subject_id, completed_at desc);
alter table public.quiz_attempts enable row level security;

drop policy if exists "Users can view their own quiz attempts" on public.quiz_attempts;
create policy "Users can view their own quiz attempts" on public.quiz_attempts
  for select using (auth.uid() = user_id);
drop policy if exists "Users can insert their own quiz attempts" on public.quiz_attempts;
create policy "Users can insert their own quiz attempts" on public.quiz_attempts
  for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own quiz attempts" on public.quiz_attempts;
create policy "Users can update their own quiz attempts" on public.quiz_attempts
  for update using (auth.uid() = user_id);
drop policy if exists "Users can delete their own quiz attempts" on public.quiz_attempts;
create policy "Users can delete their own quiz attempts" on public.quiz_attempts
  for delete using (auth.uid() = user_id);

-- ── 3. Individual quiz responses ──────────────────────────────────────────
create table if not exists public.quiz_responses (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.quiz_attempts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id text not null,
  selected_choice integer,
  is_correct boolean not null default false,
  confidence text,
  created_at timestamptz not null default now()
);
create index if not exists idx_quiz_responses_attempt
  on public.quiz_responses(attempt_id, created_at);
alter table public.quiz_responses enable row level security;

drop policy if exists "Users can view their own quiz responses" on public.quiz_responses;
create policy "Users can view their own quiz responses" on public.quiz_responses
  for select using (auth.uid() = user_id);
drop policy if exists "Users can insert their own quiz responses" on public.quiz_responses;
create policy "Users can insert their own quiz responses" on public.quiz_responses
  for insert with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own quiz responses" on public.quiz_responses;
create policy "Users can delete their own quiz responses" on public.quiz_responses
  for delete using (auth.uid() = user_id);

-- ── 4. Flashcard decks and cards ──────────────────────────────────────────
create table if not exists public.flashcard_decks (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id text not null,
  title text not null,
  description text,
  created_at timestamptz not null default now()
);
create index if not exists idx_flashcard_decks_user_subject
  on public.flashcard_decks(user_id, subject_id, created_at desc);
alter table public.flashcard_decks enable row level security;

drop policy if exists "Users can view their own flashcard decks" on public.flashcard_decks;
create policy "Users can view their own flashcard decks" on public.flashcard_decks
  for select using (auth.uid() = user_id);
drop policy if exists "Users can insert their own flashcard decks" on public.flashcard_decks;
create policy "Users can insert their own flashcard decks" on public.flashcard_decks
  for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own flashcard decks" on public.flashcard_decks;
create policy "Users can update their own flashcard decks" on public.flashcard_decks
  for update using (auth.uid() = user_id);
drop policy if exists "Users can delete their own flashcard decks" on public.flashcard_decks;
create policy "Users can delete their own flashcard decks" on public.flashcard_decks
  for delete using (auth.uid() = user_id);

create table if not exists public.flashcards (
  id text primary key,
  deck_id text not null references public.flashcard_decks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  topic text,
  front text not null,
  back text not null,
  explanation text,
  source_note text,
  ordinal integer not null default 0
);
create index if not exists idx_flashcards_deck
  on public.flashcards(deck_id, ordinal);
alter table public.flashcards enable row level security;

drop policy if exists "Users can view their own flashcards" on public.flashcards;
create policy "Users can view their own flashcards" on public.flashcards
  for select using (auth.uid() = user_id);
drop policy if exists "Users can insert their own flashcards" on public.flashcards;
create policy "Users can insert their own flashcards" on public.flashcards
  for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update their own flashcards" on public.flashcards;
create policy "Users can update their own flashcards" on public.flashcards
  for update using (auth.uid() = user_id);
drop policy if exists "Users can delete their own flashcards" on public.flashcards;
create policy "Users can delete their own flashcards" on public.flashcards
  for delete using (auth.uid() = user_id);
