-- Migration: Chat Conversations & Messages Schema
-- Enables full persistent chat history with RLS per authenticated user

-- 1. Conversations Table
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id text default 'sub-os',
  title text not null default 'New Chat',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Index for fast user conversation sorting
create index if not exists idx_conversations_user_updated 
  on public.conversations(user_id, updated_at desc);

-- Enable RLS on conversations
alter table public.conversations enable row level security;

-- Policies for conversations
drop policy if exists "Users can view their own conversations" on public.conversations;
create policy "Users can view their own conversations"
  on public.conversations
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own conversations" on public.conversations;
create policy "Users can insert their own conversations"
  on public.conversations
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own conversations" on public.conversations;
create policy "Users can update their own conversations"
  on public.conversations
  for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own conversations" on public.conversations;
create policy "Users can delete their own conversations"
  on public.conversations
  for delete
  using (auth.uid() = user_id);


-- 2. Messages Table
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  resources jsonb default null,
  citations jsonb default null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Index for fast chronological message loading
create index if not exists idx_messages_conversation 
  on public.messages(conversation_id, created_at asc);

-- Enable RLS on messages
alter table public.messages enable row level security;

-- Policies for messages
drop policy if exists "Users can view their own messages" on public.messages;
create policy "Users can view their own messages"
  on public.messages
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own messages" on public.messages;
create policy "Users can insert their own messages"
  on public.messages
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own messages" on public.messages;
create policy "Users can update their own messages"
  on public.messages
  for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own messages" on public.messages;
create policy "Users can delete their own messages"
  on public.messages
  for delete
  using (auth.uid() = user_id);
