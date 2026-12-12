-- Canonical Comega hybrid-search migration (pgvector + FTS + Reciprocal Rank Fusion)
--
-- Apply this script manually in the Supabase SQL Editor (or through Lovable).
-- Per AGENTS.md, `supabase/migrations/` is managed by Lovable, so this file is
-- kept as the reviewed artifact in the app source tree.
--
-- There is exactly ONE supported `match_chunks_hybrid` signature:
--   (p_user_id uuid, query_text text, query_embedding vector(768),
--    p_subject_id text, match_count int, rrf_k int,
--    full_text_weight float8, semantic_weight float8)
-- The older 7-argument, subject-only overload is superseded and must not be
-- used: a subject id is not an authorization boundary.

-- 1. Required extensions
create extension if not exists vector;
create extension if not exists pg_trgm;

-- 2. Document chunks table for academic RAG
create table if not exists public.document_chunks (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id text not null references public.study_documents(id) on delete cascade,
  subject_id text not null references public.subjects(id) on delete cascade,
  document_title text not null default 'Course Material',
  chunk_index integer not null default 0,
  page_number integer not null default 1,
  section_heading text,
  content text not null,
  token_count integer,
  metadata jsonb not null default '{}'::jsonb,
  -- Gemini embedding models configured at 768 dimensions.
  embedding vector(768),
  -- Weighted generated tsvector combining title, section heading, and body.
  fts tsvector generated always as (
    setweight(to_tsvector('english', coalesce(document_title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(section_heading, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(content, '')), 'C')
  ) stored,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (document_id, chunk_index)
);

alter table public.study_documents
  add column if not exists rag_status text not null default 'pending',
  add column if not exists rag_error text;

-- 3. Indexes for fast hybrid retrieval & scoped filtering
create index if not exists idx_document_chunks_user_subject
  on public.document_chunks(user_id, subject_id, document_id, chunk_index);

create index if not exists idx_document_chunks_fts
  on public.document_chunks using gin (fts);

create index if not exists idx_document_chunks_content_trgm
  on public.document_chunks using gin (content gin_trgm_ops);

create index if not exists idx_document_chunks_embedding_hnsw
  on public.document_chunks using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- 4. Row-Level Security
alter table public.document_chunks enable row level security;

drop policy if exists "Users can view their own document chunks" on public.document_chunks;
create policy "Users can view their own document chunks"
  on public.document_chunks for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own document chunks" on public.document_chunks;
create policy "Users can insert their own document chunks"
  on public.document_chunks for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own document chunks" on public.document_chunks;
create policy "Users can update their own document chunks"
  on public.document_chunks for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own document chunks" on public.document_chunks;
create policy "Users can delete their own document chunks"
  on public.document_chunks for delete
  using (auth.uid() = user_id);

-- 5. Remove any previous subject-only overload. A 7-argument function with the
-- same name would otherwise remain callable and bypass user scoping.
drop function if exists public.match_chunks_hybrid(
  text, vector, text, integer, integer, double precision, double precision
);

-- 6. Canonical user-scoped Hybrid Search RPC.
create or replace function public.match_chunks_hybrid(
  p_user_id uuid,
  query_text text,
  query_embedding vector(768),
  p_subject_id text,
  match_count integer default 8,
  rrf_k integer default 60,
  full_text_weight double precision default 1.0,
  semantic_weight double precision default 1.0
)
returns table (
  id text,
  document_id text,
  document_title text,
  content text,
  page_number integer,
  section_heading text,
  similarity double precision,
  fts_rank double precision,
  vector_rank integer,
  fts_rank_pos integer,
  rrf_score double precision
)
language sql
stable
as $$
with candidate_pool as (
  select
    dc.id,
    dc.document_id,
    dc.document_title,
    dc.content,
    dc.page_number,
    dc.section_heading,
    dc.embedding,
    dc.fts
  from public.document_chunks dc
  where dc.user_id = p_user_id
    and dc.user_id = auth.uid()
    and dc.subject_id = p_subject_id
),
semantic_search as (
  select
    cp.id,
    (1.0 - (cp.embedding <=> query_embedding))::double precision as similarity,
    row_number() over (order by cp.embedding <=> query_embedding asc)::integer as vector_rank
  from candidate_pool cp
  where query_embedding is not null
    and cp.embedding is not null
  order by cp.embedding <=> query_embedding asc
  limit greatest(match_count * 4, 20)
),
parsed_query as (
  select websearch_to_tsquery('english', coalesce(query_text, '')) as tsq
),
keyword_search as (
  select
    cp.id,
    ts_rank_cd(cp.fts, pq.tsq)::double precision as fts_rank,
    row_number() over (order by ts_rank_cd(cp.fts, pq.tsq) desc)::integer as fts_rank_pos
  from candidate_pool cp
  cross join parsed_query pq
  where pq.tsq is not null
    and pq.tsq <> ''::tsquery
    and cp.fts @@ pq.tsq
  order by fts_rank desc
  limit greatest(match_count * 4, 20)
),
fused as (
  select
    coalesce(s.id, k.id) as id,
    coalesce(s.similarity, 0.0)::double precision as similarity,
    coalesce(k.fts_rank, 0.0)::double precision as fts_rank,
    s.vector_rank,
    k.fts_rank_pos,
    (
      coalesce(semantic_weight / (rrf_k + s.vector_rank)::double precision, 0.0) +
      coalesce(full_text_weight / (rrf_k + k.fts_rank_pos)::double precision, 0.0)
    )::double precision as rrf_score
  from semantic_search s
  full outer join keyword_search k on s.id = k.id
)
select
  cp.id,
  cp.document_id,
  cp.document_title,
  cp.content,
  cp.page_number,
  cp.section_heading,
  f.similarity,
  f.fts_rank,
  f.vector_rank,
  f.fts_rank_pos,
  f.rrf_score
from fused f
join candidate_pool cp on cp.id = f.id
order by f.rrf_score desc, f.similarity desc, f.fts_rank desc
limit greatest(match_count, 1);
$$;

revoke execute on function public.match_chunks_hybrid(
  uuid, text, vector, text, integer, integer, double precision, double precision
) from public, anon;
grant execute on function public.match_chunks_hybrid(
  uuid, text, vector, text, integer, integer, double precision, double precision
) to authenticated;
