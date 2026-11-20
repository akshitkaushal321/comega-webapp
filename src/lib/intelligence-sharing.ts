import { isRemoteEnabled, supabase } from "@/lib/supabase";
import { isTemporaryDashboardEnabled, recordTemporaryDashboardEvent } from "@/lib/services/temporary-dashboard";

export type IntelligenceEventType =
  | "topic_studied"
  | "note_saved"
  | "pdf_saved"
  | "subject_created"
  | "file_uploaded";

export interface IntelligenceEventInput {
  userId?: string | null;
  type: IntelligenceEventType;
  subjectId?: string | null;
  resourceId: string;
  /** Stable key for retries; unique per user in the database. */
  idempotencyKey: string;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Best-effort event persistence. Callers should use `void recordIntelligenceEvent(...)`
 * so event collection never blocks the action that produced it. Supabase RLS
 * verifies that the supplied user ID matches the authenticated session.
 */
export async function recordIntelligenceEvent(
  event: IntelligenceEventInput
): Promise<void> {
  if (isTemporaryDashboardEnabled && !isRemoteEnabled() && event.resourceId) {
    void recordTemporaryDashboardEvent({
      type: event.type,
      section: event.type === "topic_studied" ? "ai_tutor" : "subject_library",
      resourceId: event.resourceId,
      subjectId: event.subjectId,
      idempotencyKey: event.idempotencyKey,
      metadata: event.metadata || {},
    }).catch(() => undefined);
  }
  if (!event.userId || !event.resourceId || !event.idempotencyKey || !isRemoteEnabled()) {
    return;
  }

  try {
    const { error } = await supabase.from("intelligence_events").upsert(
      {
        user_id: event.userId,
        event_type: event.type,
        subject_id: event.subjectId || null,
        resource_id: event.resourceId,
        idempotency_key: event.idempotencyKey,
        metadata: event.metadata || {},
      },
      {
        onConflict: "user_id,idempotency_key",
        ignoreDuplicates: true,
      }
    );

    if (error) {
      console.warn("Could not record intelligence event:", error.message);
    }
  } catch (error) {
    // Activity history is optional and must not interrupt the primary workflow.
    console.warn("Could not record intelligence event:", error);
  }
}
