-- Canonical Comega document-processing pipeline migration (Phase 1)
--
-- Apply this script in the Supabase SQL Editor or through Lovable. Per
-- AGENTS.md, `supabase/migrations/` is managed by Lovable, so this file is
-- kept as the reviewed artifact in the app source tree (same convention as
-- 20261201_hybrid_search_rrf.sql).
--
-- Depends on `public.study_documents` and `public.subjects` from
-- 20261113_create_library_schema.sql. Apply that first if it is missing.
--
-- Everything here is additive and idempotent: it preserves existing rows and
-- existing RLS. Until it is applied, the processing code degrades to a no-op.

-- 1. Document-level processing columns --------------------------------------
alter table public.study_documents
  add column if not exists total_pages integer,
  add column if not exists indexed_pages integer not null default 0,
  add column if not exists processing_error text,
  add column if not exists processing_started_at timestamp with time zone,
  add column if not exists processing_completed_at timestamp with time zone,
  -- Content hash for duplicate detection (Phase 5).
  add column if not exists content_hash text;

-- Extend the document status set to include 'partial' (some pages indexed,
-- some failed/skipped). A document must NEVER be 'ready' unless every
-- extractable page was indexed.
alter table public.study_documents drop constraint if exists study_documents_status_check;
alter table public.study_documents add constraint study_documents_status_check
  check (status in ('queued', 'processing', 'partial', 'ready', 'failed'));

create index if not exists idx_study_documents_processing_status
  on public.study_documents(user_id, status);
create index if not exists idx_study_documents_content_hash
  on public.study_documents(user_id, content_hash);

-- 2. Document processing jobs -----------------------------------------------
create table if not exists public.document_processing_jobs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id text not null references public.study_documents(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'failed')),
  total_pages integer,
  completed_pages integer not null default 0,
  failed_pages integer not null default 0,
  attempt_count integer not null default 0,
  last_error text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_document_processing_jobs_user
  on public.document_processing_jobs(user_id, created_at desc);
create index if not exists idx_document_processing_jobs_document
  on public.document_processing_jobs(document_id);
-- At most one active job per document.
create unique index if not exists uq_document_processing_jobs_active
  on public.document_processing_jobs(document_id)
  where status in ('queued', 'running');

alter table public.document_processing_jobs enable row level security;

drop policy if exists "Users can view their own processing jobs" on public.document_processing_jobs;
create policy "Users can view their own processing jobs"
  on public.document_processing_jobs for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own processing jobs" on public.document_processing_jobs;
create policy "Users can insert their own processing jobs"
  on public.document_processing_jobs for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own processing jobs" on public.document_processing_jobs;
create policy "Users can update their own processing jobs"
  on public.document_processing_jobs for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own processing jobs" on public.document_processing_jobs;
create policy "Users can delete their own processing jobs"
  on public.document_processing_jobs for delete
  using (auth.uid() = user_id);

-- 3. Page-level processing status (resumable checkpoints) -------------------
create table if not exists public.page_processing_status (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id text references public.document_processing_jobs(id) on delete set null,
  document_id text not null references public.study_documents(id) on delete cascade,
  page_number integer not null,
  status text not null default 'pending'
    check (status in ('pending', 'extracting', 'extracted', 'chunked', 'embedded', 'failed', 'skipped_empty')),
  chunk_count integer not null default 0,
  extracted_chars integer not null default 0,
  retry_count integer not null default 0,
  error text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (document_id, page_number)
);

create index if not exists idx_page_processing_status_document
  on public.page_processing_status(user_id, document_id, page_number);

alter table public.page_processing_status enable row level security;

drop policy if exists "Users can view their own page status" on public.page_processing_status;
create policy "Users can view their own page status"
  on public.page_processing_status for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own page status" on public.page_processing_status;
create policy "Users can insert their own page status"
  on public.page_processing_status for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own page status" on public.page_processing_status;
create policy "Users can update their own page status"
  on public.page_processing_status for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own page status" on public.page_processing_status;
create policy "Users can delete their own page status"
  on public.page_processing_status for delete
  using (auth.uid() = user_id);
