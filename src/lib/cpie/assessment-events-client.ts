import { supabase } from "@/lib/supabase";
import type { ComegaEventType, JsonValue } from "@/types/backend";
import { isTemporaryDashboardEnabled, recordTemporaryDashboardEvent } from "@/lib/services/temporary-dashboard";

export async function publishAssessmentEvent(input: {
  userId: string; type: Extract<ComegaEventType, "assessment_created" | "assessment_started" | "assessment_completed">;
  subjectId: string; assessmentId: string; attemptId?: string; idempotencyKey: string;
  metadata?: Record<string, JsonValue>;
}): Promise<void> {
  if (isTemporaryDashboardEnabled) {
    void recordTemporaryDashboardEvent({
      type: input.type,
      section: "skill_assessment",
      resourceId: input.attemptId || input.assessmentId,
      subjectId: input.subjectId,
      idempotencyKey: input.idempotencyKey,
      metadata: { ...input.metadata, subjectTitle: input.metadata?.subjectTitle ?? "" },
    }).catch(() => undefined);
  }
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token || data.session?.user.id !== input.userId) return;
    const deliver = () => fetch("/api/cpie/assessment-events", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...input, userId: undefined }), keepalive: true,
    });
    // fetch only rejects on network failure; HTTP errors resolve quietly, so
    // check status explicitly and retry once (idempotency key makes it safe).
    let response = await deliver().catch(() => null);
    if (!response || response.status >= 500) response = await deliver().catch(() => null);
    if (!response || !response.ok) {
      console.warn(`CPIE Assessment event delivery failed (${response ? `HTTP ${response.status}` : "network error"}); event ${input.idempotencyKey} may be missing.`);
    }
  } catch (error) { console.warn("CPIE Assessment event delivery failed:", error); }
}
