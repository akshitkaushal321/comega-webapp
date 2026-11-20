import { supabase } from "@/lib/supabase";
import type { ComegaEventType, JsonValue } from "@/types/backend";
import { isTemporaryDashboardEnabled, recordTemporaryDashboardEvent } from "@/lib/services/temporary-dashboard";

/** Best-effort bridge from existing Library operations into the server CPIE process. */
export async function publishLibraryEvent(input: {
  userId?: string;
  type: Extract<ComegaEventType, "subject_created" | "file_uploaded" | "note_saved" | "pdf_saved" | "document_updated" | "note_created" | "resource_changed">;
  subjectId: string;
  resourceId: string;
  metadata?: Record<string, JsonValue>;
  idempotencyKey: string;
}): Promise<void> {
  if (isTemporaryDashboardEnabled) {
    void recordTemporaryDashboardEvent({
      type: input.type,
      section: "subject_library",
      resourceId: input.resourceId,
      subjectId: input.subjectId,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
    }).catch(() => undefined);
  }
  if (!input.userId) return;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token || data.session?.user.id !== input.userId) return;
    await fetch("/api/cpie/library-events", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...input, userId: undefined }),
      keepalive: true,
    });
  } catch (error) {
    console.warn("CPIE Library event delivery failed:", error);
  }
}
