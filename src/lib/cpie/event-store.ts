import type { SupabaseClient } from "@supabase/supabase-js";
import type { ComegaEvent, ComegaEventType, ComegaSection, JsonValue } from "@/types/backend";
import { isCasualStoredTopic } from "./intent-classifier.ts";

/**
 * Durable CPIE event storage.
 *
 * `intelligence_events` is the single source of truth for activity across
 * sessions; the in-memory bus remains a request-scoped accelerator only.
 */

const ASSESSMENT_TYPES = new Set<ComegaEventType>([
  "assessment_created",
  "assessment_started",
  "assessment_completed",
]);

const SESSION_TYPES = new Set<ComegaEventType>([
  "study_session_started",
  "study_session_paused",
  "study_session_completed",
]);

export function sectionForEventType(type: ComegaEventType): ComegaSection {
  if (type === "topic_studied") return "ai_tutor";
  if (ASSESSMENT_TYPES.has(type)) return "skill_assessment";
  if (SESSION_TYPES.has(type)) return "dashboard";
  return "subject_library";
}

export interface PersistedEventRow {
  id: string;
  user_id: string;
  event_type: string;
  subject_id: string | null;
  resource_id: string | null;
  idempotency_key: string;
  occurred_at: string;
  metadata: Record<string, JsonValue> | null;
}

/** Map a database row to the shared event contract. */
export function rowToComegaEvent(row: PersistedEventRow): ComegaEvent {
  const type = row.event_type as ComegaEventType;
  return {
    id: row.id,
    userId: row.user_id,
    section: sectionForEventType(type),
    type,
    subjectId: row.subject_id ?? undefined,
    resourceId: row.resource_id ?? undefined,
    occurredAt: row.occurred_at,
    idempotencyKey: row.idempotency_key,
    metadata: row.metadata ?? undefined,
  };
}

export interface PersistEventResult {
  ok: boolean;
  error?: string;
}

/**
 * Persist one event for the authenticated user. Duplicate idempotency keys are
 * ignored, matching the in-memory bus semantics.
 */
export async function persistComegaEvent(
  supabase: SupabaseClient,
  event: ComegaEvent
): Promise<PersistEventResult> {
  // Backend intent gate (defence in depth — clients already classify):
  // casual chat must never enter the analytics store. A stored topic that is
  // itself just a greeting/small talk is dropped even if a client labelled
  // it as learning; explicit casual intent is always dropped.
  if (event.type === "topic_studied") {
    const intent = typeof event.metadata?.intent === "string" ? event.metadata.intent : null;
    const topic = typeof event.metadata?.topic === "string" ? event.metadata.topic : null;
    if (intent === "casual" || intent === "greeting" || isCasualStoredTopic(topic)) {
      return { ok: true };
    }
  }
  const { error } = await supabase.from("intelligence_events").upsert(
    {
      id: event.id,
      user_id: event.userId,
      event_type: event.type,
      subject_id: event.subjectId ?? null,
      resource_id: event.resourceId ?? null,
      idempotency_key: event.idempotencyKey,
      occurred_at: event.occurredAt,
      metadata: event.metadata ?? {},
    },
    { onConflict: "user_id,idempotency_key", ignoreDuplicates: true }
  );

  if (error) {
    console.error("[cpie] could not persist intelligence event:", error.message);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/** Load the user's durable event history (newest first). */
export async function loadComegaEvents(
  supabase: SupabaseClient,
  userId: string,
  limit = 200
): Promise<{ ok: true; events: ComegaEvent[] } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("intelligence_events")
    .select(
      "id,user_id,event_type,subject_id,resource_id,idempotency_key,occurred_at,metadata"
    )
    .eq("user_id", userId)
    .order("occurred_at", { ascending: false })
    .limit(limit);

  if (error) return { ok: false, error: error.message };
  return { ok: true, events: (data ?? []).map((row) => rowToComegaEvent(row as PersistedEventRow)) };
}
