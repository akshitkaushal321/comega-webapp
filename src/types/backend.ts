import type { Assessment, AssessmentAttempt, DashboardSummary, GeneratedResource, Message, StudyDocument, StudyOutput, Subject } from "@/types";

/** Stable identifiers shared by section services, events, and CPIE. */
export type ComegaSection = "ai_tutor" | "subject_library" | "skill_assessment" | "dashboard";

export type ComegaEventType =
  | "topic_studied" | "note_saved" | "pdf_saved" | "subject_created" | "file_uploaded"
  | "assessment_created" | "assessment_started" | "assessment_completed" | "document_updated" | "note_created" | "resource_changed" | "study_session_started" | "study_session_paused"
  | "study_session_completed";

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export interface ComegaEvent {
  id: string;
  userId: string;
  section: ComegaSection;
  type: ComegaEventType;
  subjectId?: string | null;
  resourceId?: string | null;
  occurredAt: string;
  idempotencyKey: string;
  metadata?: Record<string, JsonValue>;
}

/** Request-scoped, authenticated context. Adapters must derive userId from auth, not payloads. */
export interface ServiceContext {
  userId: string;
  requestId: string;
  signal?: AbortSignal;
  locale?: string;
  timezone?: string;
}

export type ServiceErrorCode = "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "RATE_LIMITED" | "UNAVAILABLE" | "INTERNAL";
export interface ServiceError {
  code: ServiceErrorCode;
  message: string;
  requestId?: string;
  details?: Record<string, JsonValue>;
}
export type ServiceResult<T> = { ok: true; data: T } | { ok: false; error: ServiceError };

export interface TutorRequest { message: string; subjectId: string; conversationId?: string; history?: Array<{ role: "user" | "assistant"; content: string }>; stream?: boolean; regenerateAngle?: "simpler" | "detailed" | "exam_focus"; }
export interface TutorResponse { message: Message; }
export type TutorStreamEvent =
  | { type: "token"; text: string }
  | { type: "sources"; sources: import("@/types/research").ExternalSource[] }
  | { type: "done"; cleanText: string; resources?: GeneratedResource[]; sources?: import("@/types/research").ExternalSource[]; compact?: boolean };

export interface LibraryListRequest { subjectId?: string; query?: string; cursor?: string; limit?: number; }
export interface LibraryListResponse { subjects: Subject[]; documents: StudyDocument[]; outputs: StudyOutput[]; nextCursor?: string; }
export interface LibraryCreateSubjectRequest { title: string; code?: string; description?: string; }
export interface LibrarySaveOutputRequest { subjectId: string; title: string; type: StudyOutput["type"]; content: string; sourceMessageId?: string; }

export interface AssessmentGenerateRequest { subjectId: string; topic?: string; difficulty: Assessment["difficulty"]; questionCount: number; }
export interface AssessmentGenerateResponse { assessment: Assessment; }
export interface AssessmentSubmitRequest { assessmentId: string; responses: Record<string, number>; }
export interface AssessmentSubmitResponse { attempt: AssessmentAttempt; }

export interface DashboardQuery { timeframe: "daily" | "weekly" | "monthly" | "yearly"; from?: string; to?: string; }
export interface DashboardResponse { summary: DashboardSummary; }

/** CPIE is an outbound port: section services publish facts; CPIE may return derived context. */
export interface CpieEventPublisher { publish(context: ServiceContext, event: ComegaEvent): Promise<ServiceResult<void>>; }
export interface CpieContextProvider { getContext(context: ServiceContext, query: CpieContextQuery): Promise<ServiceResult<CpieContext>>; }
export interface CpieContextQuery { section: ComegaSection; subjectId?: string; topic?: string; }
export interface CpieContext { relevantTopics: string[]; recentEvents: ComegaEvent[]; recommendations: string[]; }

export interface CpieUserContext extends ServiceContext { section: ComegaSection; subjectId?: string; topic?: string; }
export interface InterpretedIntelligence { userId: string; section: ComegaSection; subjectId?: string; signals: Array<{ key: string; value: JsonValue; confidence: number; sourceEventIds: string[] }>; generatedAt: string; }
export type CpieDecisionKind = "recommend_topic" | "review_topic" | "generate_assessment" | "save_resource" | "no_action";
export interface CpieDecision { id: string; userId: string; targetSection: ComegaSection; kind: CpieDecisionKind; title: string; rationale: string; subjectId?: string; topic?: string; sourceSignalKeys: string[]; createdAt: string; }
export interface CpieOrchestrationRequest { context: CpieUserContext; event?: ComegaEvent; query?: CpieContextQuery; }
export interface CpieOrchestrationResult { userId: string; interpreted: InterpretedIntelligence; decisions: CpieDecision[]; context: CpieContext; }
