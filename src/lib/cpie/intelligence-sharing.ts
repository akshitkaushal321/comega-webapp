import type { CpieContext, CpieContextProvider, CpieContextQuery, CpieEventPublisher, ComegaEvent, ComegaEventType, ComegaSection, ServiceContext, ServiceResult } from "@/types/backend";
import type { IntelligenceEventRepository } from "@/lib/cpie/data-interpretation";

type EventHandler = (event: ComegaEvent) => void | Promise<void>;
export interface EventSubscription { consumer: ComegaSection; source?: ComegaSection; types?: ComegaEventType[]; handler: EventHandler; }
export interface IntelligenceSharingOptions { maxEvents?: number; onHandlerError?: (error: unknown, event: ComegaEvent) => void; }

const sections: ComegaSection[] = ["ai_tutor", "subject_library", "skill_assessment", "dashboard"];
const eventTypes: ComegaEventType[] = ["topic_studied", "note_saved", "pdf_saved", "subject_created", "file_uploaded", "assessment_created", "assessment_started", "assessment_completed", "document_updated", "note_created", "resource_changed", "study_session_started", "study_session_paused", "study_session_completed"];
const sectionEventTypes: Record<ComegaSection, ComegaEventType[]> = {
  ai_tutor: ["topic_studied"],
  subject_library: ["note_saved", "pdf_saved", "subject_created", "file_uploaded", "document_updated", "note_created", "resource_changed"],
  skill_assessment: ["assessment_created", "assessment_started", "assessment_completed"],
  dashboard: ["study_session_started", "study_session_paused", "study_session_completed"],
};
const allowedSources: Record<ComegaSection, ComegaSection[]> = {
  ai_tutor: ["ai_tutor", "subject_library", "skill_assessment"],
  subject_library: ["subject_library"],
  skill_assessment: ["ai_tutor", "subject_library", "skill_assessment"],
  dashboard: ["ai_tutor", "subject_library", "skill_assessment", "dashboard"],
};

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function validJson(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 100 && value.every((item) => validJson(item, depth + 1));
  return isRecord(value) && Object.keys(value).length <= 100 && Object.values(value).every((item) => validJson(item, depth + 1));
}

export function validateComegaEvent(event: unknown, context: ServiceContext): event is ComegaEvent {
  if (!isRecord(event)) return false;
  return typeof event.id === "string" && event.id.length > 0 && event.id.length <= 128
    && typeof event.userId === "string" && event.userId === context.userId
    && typeof event.section === "string" && sections.includes(event.section as ComegaSection)
    && typeof event.type === "string" && eventTypes.includes(event.type as ComegaEventType)
    && sectionEventTypes[event.section as ComegaSection].includes(event.type as ComegaEventType)
    && typeof event.idempotencyKey === "string" && event.idempotencyKey.length > 0 && event.idempotencyKey.length <= 256
    && typeof event.occurredAt === "string" && Number.isFinite(Date.parse(event.occurredAt))
    && (event.subjectId === undefined || event.subjectId === null || typeof event.subjectId === "string")
    && (event.resourceId === undefined || event.resourceId === null || typeof event.resourceId === "string")
    && (event.metadata === undefined || (isRecord(event.metadata) && validJson(event.metadata)));
}

/** Volatile, process-local CPIE event bus. Persistence remains the responsibility of existing adapters. */
export class InMemoryIntelligenceSharing implements CpieEventPublisher, CpieContextProvider, IntelligenceEventRepository {
  private readonly events: ComegaEvent[] = [];
  private readonly dedupe = new Map<string, string>();
  private readonly subscriptions = new Set<EventSubscription>();
  private readonly maxEvents: number;
  private readonly onHandlerError?: IntelligenceSharingOptions["onHandlerError"];

  constructor(options: IntelligenceSharingOptions = {}) {
    this.maxEvents = Math.max(1, Math.min(options.maxEvents ?? 100, 200));
    this.onHandlerError = options.onHandlerError;
  }

  subscribe(subscription: EventSubscription): () => void {
    this.subscriptions.add(subscription);
    return () => this.subscriptions.delete(subscription);
  }

  async publish(context: ServiceContext, event: ComegaEvent): Promise<ServiceResult<void>> {
    if (!context.userId) return { ok: false, error: { code: "UNAUTHENTICATED", message: "Authenticated user context is required.", requestId: context.requestId } };
    if (!validateComegaEvent(event, context)) return { ok: false, error: { code: "VALIDATION", message: "Invalid or unauthorized intelligence event.", requestId: context.requestId } };
    const key = `${event.userId}:${event.idempotencyKey}`;
    const existing = this.dedupe.get(key);
    if (existing) return { ok: true, data: undefined };
    const copy: ComegaEvent = { ...event, metadata: event.metadata ? { ...event.metadata } : undefined };
    this.dedupe.set(key, copy.id);
    this.events.push(copy);
    this.trimForUser(event.userId);
    await Promise.all([...this.subscriptions]
      .filter((sub) => allowedSources[sub.consumer].includes(event.section)
        && (!sub.source || sub.source === event.section)
        && (!sub.types || sub.types.includes(event.type)))
      .map(async (sub) => {
        try { await sub.handler({ ...copy, metadata: copy.metadata ? { ...copy.metadata } : undefined }); }
        catch (error) { this.onHandlerError?.(error, copy); }
      }));
    return { ok: true, data: undefined };
  }

  async getContext(context: ServiceContext, query: CpieContextQuery): Promise<ServiceResult<CpieContext>> {
    if (!context.userId) return { ok: false, error: { code: "UNAUTHENTICATED", message: "Authenticated user context is required.", requestId: context.requestId } };
    if (!sections.includes(query.section)) return { ok: false, error: { code: "VALIDATION", message: "Unknown requesting section.", requestId: context.requestId } };
    const visible = this.events.filter((event) => event.userId === context.userId && allowedSources[query.section].includes(event.section)
      && (!query.subjectId || event.subjectId === query.subjectId));
    const seenTopics = new Set<string>();
    const relevantTopics = visible
      .filter((event) => event.type === "topic_studied")
      .map((event) => String(event.metadata?.topic ?? event.resourceId ?? "").trim())
      .filter((topic) => {
        if (!topic) return false;
        const key = topic.toLowerCase();
        if (seenTopics.has(key)) return false;
        seenTopics.add(key);
        return true;
      });
    return {
      ok: true,
      data: {
        relevantTopics,
        recentEvents: visible.slice(-25).reverse().map((event) => ({ ...event, metadata: event.metadata ? { ...event.metadata } : undefined })),
        recommendations: [],
      },
    };
  }

  async listRecent(context: ServiceContext, limit: number): Promise<ComegaEvent[]> {
    const safeLimit = Math.max(0, Math.min(200, Math.floor(limit)));
    return this.events.filter((event) => event.userId === context.userId).slice(-safeLimit).reverse().map((event) => ({ ...event, metadata: event.metadata ? { ...event.metadata } : undefined }));
  }

  /**
   * Per-user eviction: one busy user can never evict another user's history
   * (the previous global FIFO silently dropped other users' events). A large
   * global safety bound still caps absolute memory across all users.
   */
  private trimForUser(userId: string): void {
    let guard = 0;
    while (guard++ < 10_000) {
      const userEvents = this.events.filter((event) => event.userId === userId);
      if (userEvents.length <= this.maxEvents) break;
      const oldest = userEvents[0];
      const index = this.events.indexOf(oldest);
      if (index < 0) break;
      this.events.splice(index, 1);
      this.dedupe.delete(`${oldest.userId}:${oldest.idempotencyKey}`);
    }
    while (this.events.length > 5_000) {
      const removed = this.events.shift();
      if (removed) this.dedupe.delete(`${removed.userId}:${removed.idempotencyKey}`);
    }
  }
}

/** App composition can inject this singleton into CpiePorts; state is process-local and non-durable. */
export const intelligenceSharing = new InMemoryIntelligenceSharing();
