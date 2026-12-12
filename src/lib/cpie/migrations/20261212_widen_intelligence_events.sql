-- Widen the durable CPIE event types.
--
-- Why: `public.intelligence_events` originally allowed only five event types
-- (topic_studied, note_saved, pdf_saved, subject_created, file_uploaded) while
-- the CPIE pipeline also emits assessment, note/document and study-session
-- events. Without this migration those events remain volatile in memory.
--
-- Per AGENTS.md this file lives outside `supabase/migrations/`; apply it in the
-- Supabase SQL Editor (or through Lovable).

alter table public.intelligence_events
  drop constraint if exists intelligence_events_event_type_check;

alter table public.intelligence_events
  add constraint intelligence_events_event_type_check check (event_type in (
    'topic_studied',
    'note_saved',
    'pdf_saved',
    'subject_created',
    'file_uploaded',
    'assessment_created',
    'assessment_started',
    'assessment_completed',
    'document_updated',
    'note_created',
    'resource_changed',
    'study_session_started',
    'study_session_paused',
    'study_session_completed'
  ));

-- Upserts ignore duplicate idempotency keys; an update policy keeps conflicts
-- deterministic without granting broad write access.
drop policy if exists "Users can update their own intelligence events" on public.intelligence_events;
create policy "Users can update their own intelligence events"
  on public.intelligence_events for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
