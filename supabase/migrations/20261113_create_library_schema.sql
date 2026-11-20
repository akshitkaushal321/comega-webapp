-- Migration: Library Schema (Subjects, Documents, Notes, Storage)
-- Enables full persistent Subject Library with Supabase Storage and RLS

-- 1. Subjects Table
create table if not exists public.subjects (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  code text,
  description text,
  color text default '#579BFF',
  document_count integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_subjects_user on public.subjects(user_id, created_at desc);

alter table public.subjects enable row level security;

drop policy if exists "Users can view their own subjects" on public.subjects;
create policy "Users can view their own subjects"
  on public.subjects for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own subjects" on public.subjects;
create policy "Users can insert their own subjects"
  on public.subjects for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own subjects" on public.subjects;
create policy "Users can update their own subjects"
  on public.subjects for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own subjects" on public.subjects;
create policy "Users can delete their own subjects"
  on public.subjects for delete
  using (auth.uid() = user_id);


-- 2. Study Documents Table (Files: PDFs, Docs, Code)
create table if not exists public.study_documents (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id text not null references public.subjects(id) on delete cascade,
  filename text not null,
  storage_key text not null,
  file_url text,
  mime_type text not null default 'application/pdf',
  file_size bigint not null default 0,
  status text not null default 'ready' check (status in ('queued', 'processing', 'ready', 'failed')),
  page_count integer default 1,
  content text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_study_documents_user_subject 
  on public.study_documents(user_id, subject_id, created_at desc);

alter table public.study_documents enable row level security;

drop policy if exists "Users can view their own documents" on public.study_documents;
create policy "Users can view their own documents"
  on public.study_documents for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own documents" on public.study_documents;
create policy "Users can insert their own documents"
  on public.study_documents for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own documents" on public.study_documents;
create policy "Users can update their own documents"
  on public.study_documents for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own documents" on public.study_documents;
create policy "Users can delete their own documents"
  on public.study_documents for delete
  using (auth.uid() = user_id);


-- 3. Study Notes Table (Notes explicitly saved by user from AI Tutor or Library)
create table if not exists public.study_notes (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id text not null references public.subjects(id) on delete cascade,
  title text not null,
  content text not null,
  type text not null default 'note' check (type in ('summary', 'note', 'flashcard', 'practice_draft', 'guide')),
  source_message_id text,
  source_document_id text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_study_notes_user_subject 
  on public.study_notes(user_id, subject_id, created_at desc);

alter table public.study_notes enable row level security;

drop policy if exists "Users can view their own notes" on public.study_notes;
create policy "Users can view their own notes"
  on public.study_notes for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own notes" on public.study_notes;
create policy "Users can insert their own notes"
  on public.study_notes for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own notes" on public.study_notes;
create policy "Users can update their own notes"
  on public.study_notes for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own notes" on public.study_notes;
create policy "Users can delete their own notes"
  on public.study_notes for delete
  using (auth.uid() = user_id);


-- 4. Supabase Storage Bucket Setup
insert into storage.buckets (id, name, public)
values ('study-files', 'study-files', true)
on conflict (id) do nothing;

drop policy if exists "Users can upload their own study files" on storage.objects;
create policy "Users can upload their own study files"
  on storage.objects for insert
  with check (
    bucket_id = 'study-files' and
    (auth.uid())::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users can view their own study files" on storage.objects;
create policy "Users can view their own study files"
  on storage.objects for select
  using (
    bucket_id = 'study-files' and
    (auth.uid())::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users can delete their own study files" on storage.objects;
create policy "Users can delete their own study files"
  on storage.objects for delete
  using (
    bucket_id = 'study-files' and
    (auth.uid())::text = (storage.foldername(name))[1]
  );
