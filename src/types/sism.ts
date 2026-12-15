/**
 * SISM — Series of Intelligence Systems Modules
 *
 * Shared contracts for the modular Comega intelligence pipeline.
 *
 * STEP 1 OF SISM: TYPES ONLY.
 * This file deliberately contains no runtime code. The existing tutor route
 * and helpers keep working unchanged until each system is wrapped one by one.
 *
 * Design rules encoded here:
 * - Seven systems plus an Orchestrator and a single Provider Gateway.
 * - One LLM generation call per turn, owned by the Intelligence System.
 * - Deterministic systems pass typed objects; they never prompt each other.
 * - Optional stages degrade instead of failing the turn.
 * - Memory holds preferences, summaries and explicitly consented facts only.
 */

import type { ExternalSource, QueryAnalysis, WebImage } from "@/types/research";
import type { GeneratedResource, SourceReference } from "@/types";
import type { ReasoningEffort } from "@/lib/ai/effort";

/* ─── Core primitives ───────────────────────────────────────────────────── */

export type SISMLanguage = "en" | "hi" | "hinglish";
export type SISMScript = "latin" | "devanagari";
export type SISMTone = "casual" | "neutral" | "formal";
export type SISMIntent =
  | "definition"
  | "comparison"
  | "procedure"
  | "exam_prep"
  | "current_info"
  | "calculation"
  | "causal"
  | "general";

export type SISMRouteClass =
  | "SIMPLE_EXPLAINER"
  | "SYLLABUS_LOOKUP"
  | "FACT_CHECK"
  | "DEEP_COMPARATIVE_ANALYSIS";

export interface SISMDecomposedSubQuery {
  entity: string;
  query: string;
  anchorTerms: string[];
}

export type SISMRetrievalMode = "internal_hybrid" | "external_web" | "hybrid+web";

export interface SISMTurnTelemetry {
  requestId: string;
  intent_route: SISMRouteClass;
  sub_queries_count: number;
  retrieval_mode: SISMRetrievalMode;
  retry_triggered: boolean;
  degraded_reasons: SISMDegradationReason[];
  tier1_source_ratio: number;
  unsupported_sentence_count: number;
  retrieval_latency_ms: number;
  llm_latency_ms: number;
  total_latency_ms: number;
  estimated_token_cost_usd: number;
  allowExternalResearch: boolean;
  externalSearchQueries: string[];
  externalChunksCount: number;
  topExternalSources: Array<{ url: string; snippet: string }>;
}

export type SISMRequestKind = "research" | "conversation";

export type SISMDegradationReason =
  | "history_truncated"
  | "no_subject_documents"
  | "knowledge_unavailable"
  | "search_unavailable"
  | "images_unavailable"
  | "memory_unavailable"
  | "low_confidence_analysis"
  | "provider_fallback"
  | "output_truncated"
  | "validation_stripped"
  | "ungrounded_claim_stripped"
  | "ambiguous_reference";

export type SISMViolationKind =
  | "citation"
  | "chart"
  | "resource"
  | "budget"
  | "privacy";

export type SISMStage =
  | "validate"
  | "nlp"
  | "context"
  | "memory"
  | "knowledge"
  | "images"
  | "plan"
  | "personality"
  | "generate"
  | "validate_output"
  | "persist";

/**
 * User-facing research progress stages. Emitted by the orchestrator as `stage`
 * events on the tutor SSE stream so the UI can render an accurate activity
 * indicator instead of a static label.
 */
export type SISMResearchStage =
  | "understanding"
  | "retrieval"
  | "evaluating"
  | "verifying"
  | "preparing";

/* ─── Request / history ─────────────────────────────────────────────────── */

export interface SISMHistoryEntry {
  role: "user" | "assistant";
  content: string;
}

export interface SISMAttachment {
  name: string;
  mimeType: string;
  dataUrl: string;
}

export interface SISMSubjectContextFile {
  name: string;
  mimeType: string;
  content?: string;
  fileUrl?: string;
}

export interface SISMSubjectContext {
  subjectId: string;
  subjectTitle: string;
  files: SISMSubjectContextFile[];
  /** Deterministic fingerprint over all subject documents; invalidates caches on add/update/delete. */
  subjectVersion?: string;
  /** Files in Subject Library that are not readable/indexed yet (never pretend to have read them). */
  unavailableFiles?: Array<{ name: string; status: string; reason: string }>;
  /** Chapter/section outline across indexed subject documents. */
  outlines?: Array<{
    documentId: string;
    documentTitle: string;
    headings: Array<{ heading: string; pageNumber: number }>;
    pageCount: number;
  }>;
  /** Follow-up document/chapter hints carried from prior conversation turns. */
  followUpDocumentHints?: string[];
}

export interface SISMRequest {
  requestId: string;
  userId?: string;
  /** Verified Supabase access token for the current user, used for RLS-scoped RAG. */
  accessToken?: string;
  conversationId: string;
  message: string;
  history: SISMHistoryEntry[];
  subjectContext?: SISMSubjectContext;
  studentData?: string;
  attachments?: SISMAttachment[];
  effort: ReasoningEffort;
  responseLanguage: SISMLanguage | "auto";
  allowExternalResearch: boolean;
  /** Separate from text RAG — controls real web image lookup only. Defaults to true. */
  allowWebImages?: boolean;
  /** User consented to personalization (client's saved `allowDataPersonalization`). Verified server-side via the caller. */
  includeUserContext?: boolean;
  /** Optional authoritative context assembled by an existing caller (identity, learning signals). */
  systemContext?: string;
  /** Request-scoped emotional read from the shared NLP pass; never persisted. */
  emotionalContext?: Pick<QueryAnalysis, "emotion" | "emotionalSignal" | "adaptiveProfile">;
  /**
   * Route-level NLP result, computed once against the raw history. When
   * present the orchestrator reuses it instead of re-analysing against an
   * already-truncated history (which could lose a follow-up's antecedent).
   */
  precomputedAnalysis?: QueryAnalysis;
  abortSignal?: AbortSignal;
}

/* ─── System outputs ────────────────────────────────────────────────────── */

/** NLP System output — the single source of truth for request analysis. */
export interface SISMAnalysis {
  language: SISMLanguage;
  script: SISMScript;
  tone: SISMTone;
  emotion?: QueryAnalysis["emotion"];
  emotionalSignal?: QueryAnalysis["emotionalSignal"];
  adaptiveProfile?: QueryAnalysis["adaptiveProfile"];
  verbosityRequest?: QueryAnalysis["verbosityRequest"];
  intent: SISMIntent;
  keyphrases: string[];
  isFollowUp: boolean;
  followUpKind?: QueryAnalysis["followUpKind"];
  ambiguousFollowUp?: boolean;
  resolvedQuestion: string;
  queries: string[];
  requestKind: SISMRequestKind;
  effort?: QueryAnalysis["effort"];
  complexity?: QueryAnalysis["complexity"];
  secondaryIntents?: QueryAnalysis["secondaryIntents"];
  responseDepth?: QueryAnalysis["responseDepth"];
  ambiguity: boolean;
  confidence: number;
  /** Deterministically extracted user constraints (mandatory vs. preferences). */
  constraints?: { mandatory: string[]; preferences: string[] };
  routeClass?: SISMRouteClass;
  decomposedSubQueries?: SISMDecomposedSubQuery[];
  degraded?: SISMDegradationReason;
}

/** Context Awareness System output — request-scoped, never persisted. */
export interface SISMWorkingContext {
  messages: SISMHistoryEntry[];
  subjectExcerpt: string;
  studentSnapshot: string;
  references: string[];
  charBudgetUsed: number;
  traceReason: string;
  /** Active topics from the selected exchanges, ordered by relevance. */
  topics?: string[];
  /** Multiple interpretations of the current reference remain plausible. */
  ambiguous?: boolean;
  /** Long exchanges or documents were compressed to fit the budget. */
  compressed?: boolean;
  /** Compact meaning-preserving summary handed to downstream systems. */
  contextSummary?: string;
  degraded?: SISMDegradationReason;
}

/** Explicitly confirmed student fact. Never auto-extracted by an LLM. */
export interface SISMConsentedFact {
  id: string;
  userId: string;
  key: string;
  value: string;
  source: "explicit";
  consentAt: string;
  confirmedAt?: string;
  createdAt: string;
  expiresAt?: string;
}

export interface SISMConversationSummary {
  conversationId: string;
  summary: string;
  updatedAt: string;
}

/** Memory System output — persistent state, consent-aware. */
export interface SISMUserContext {
  profile?: { name?: string };
  goals?: { preparingFor?: string; dailyGoal?: string; subjects?: string; level?: string };
  subjects: Array<{ title: string; code?: string }>;
  recentDocuments: Array<{ filename: string; subjectTitle: string }>;
  recentNotes: Array<{ title: string; type: string }>;
  studyActivity?: {
    activeMinutes30d: number;
    sessions30d: number;
    topSubject?: string;
  };
  assessments?: {
    averageScore?: number;
    strengths: string[];
    weaknesses: string[];
  };
  recentTopics?: string[];
  recentConversations: Array<{ title: string; updatedAt: string }>;
}

export interface SISMMemorySnapshot {
  preferences: Record<string, string | number | boolean>;
  summaries: SISMConversationSummary[];
  consentedFacts: SISMConsentedFact[];
  /** Compact server-assembled real app data (authenticated users only). */
  userContext?: SISMUserContext;
  /** Ready-to-inject prompt text derived from userContext (budgeted ~1,500 chars). */
  userContextText?: string;
  degraded?: SISMDegradationReason;
}

/** One unified evidence item for both student documents and web results. */
export interface SISMEvidence {
  id: string;
  kind: "local" | "web";
  title: string;
  text: string;
  sourceId: string;
  url?: string;
  page?: number;
  score: number;
  publishedDate?: string;
}

export interface SISMEvidenceConflict {
  entity: string;
  unit: string;
  claims: Array<{
    sourceId: number;
    value: string;
    publishedDate?: string;
    authorityTier?: number;
  }>;
}

/** Knowledge System output. */
export interface SISMEvidenceBundle {
  evidence: SISMEvidence[];
  sources: ExternalSource[];
  searchQueries?: string[];
  retryTriggered?: boolean;
  missingEntities?: string[];
  /** Deterministic sufficiency verdict from the knowledge grader. */
  sufficient?: boolean;
  tier1SourceRatio?: number;
  conflicts?: SISMEvidenceConflict[];
  degraded?: SISMDegradationReason;
}

/** Separate web-image result — never mixed into text RAG or LLM generation. */
export interface SISMImageBundle {
  images: WebImage[];
  degraded?: SISMDegradationReason;
}

/** Intent categories used by the separate image permission classifier. */
export type ImageIntent =
  | "knowledge"
  | "explanation"
  | "research"
  | "analysis"
  | "comparison"
  | "conversational"
  | "problem_solving"
  | "creation"
  | "summarization"
  | "coding"
  | "planning"
  | "advice"
  | "transformation"
  | "follow_up"
  | "other";

/** Permission decision — kept separate from retrieval and relevance ranking. */
export interface ImagePermission {
  allowed: boolean;
  intents: ImageIntent[];
  primary: ImageIntent;
  reason: string;
  /** Exact entities/subjects requested, in the user's own wording where possible. */
  entities: string[];
  /** Token groups that must match a candidate image (comparison → one group per subject). */
  entityGroups: string[][];
  /** The kind of visual that best supports this answer. */
  visualKind?: "photograph" | "product" | "diagram" | "illustration" | "chart" | "technical" | "screenshot";
  /** How many distinct visuals are useful (never more than two). */
  suggestedCount?: 1 | 2;
}

/** Deterministic image lookup used only when the Planner asks for it. */
export interface ImageRetrievalSystem {
  search(input: {
    query: string;
    count: number;
    abortSignal?: AbortSignal;
    /** Precise entity groups supplied by the permission classifier. */
    requiredGroups?: string[][];
    /** Preferred visual representation for query shaping and ranking. */
    visualKind?: ImagePermission["visualKind"];
    /** Effort controls how widely and strictly candidates are evaluated. */
    effort?: ReasoningEffort;
  }): Promise<SISMImageBundle>;
}

export type SISMPlanSection =
  | "direct_answer"
  | "reasoning"
  | "example"
  | "steps"
  | "comparison"
  | "formula"
  | "mistakes"
  | "summary"
  | "next_step";

/** Response Architecture System output. */
export interface SISMResponsePlan {
  sections: SISMPlanSection[];
  formatFlags: {
    table?: boolean;
    chart?: boolean;
    resource?: boolean;
    math?: boolean;
    /** Set by the Planner when real web images would help the answer. */
    images?: boolean;
  };
  depth: "brief" | "balanced" | "thorough";
  maxOutputTokens: number;
  /** Deterministic sub-questions derived when the analysis flags a complex question. */
  subQuestions?: string[];
}

/** Personality Adaptation System output. */
export interface SISMStyleDirectives {
  tone: SISMTone;
  /** Stable communication style chosen by Personality, independent of NLP tone. */
  communicationStyle?: "friendly" | "professional" | "neutral";
  register: SISMLanguage;
  emojiLevel: "none" | "light" | "expressive";
  verbosity: "concise" | "balanced" | "detailed";
  /** How much structure the reply should use, independent of its facts. */
  formatting?: "structured" | "compact" | "plain" | "auto";
  /** Stable explanation preference, where the user has expressed one. */
  explanationStyle?: "stepwise" | "examples" | "brief";
  restrictions: string[];
}

export interface SISMValidationGrounding {
  confidence: "high" | "medium" | "low";
  unsupportedCount: number;
  unsupportedSentences: string[];
  numericalClaimsFlagged: number;
}

/** Intelligence System output — the only object validated before display. */
export interface SISMGenerationEnvelope {
  body: string;
  resources?: GeneratedResource[];
  citations?: SourceReference[];
  sources?: ExternalSource[];
  compact?: boolean;
  finishReason: string | null;
  grounding?: SISMValidationGrounding;
}

export interface SISMViolation {
  kind: SISMViolationKind;
  detail: string;
  removed?: string[];
}

/** Validator output — deterministic strip-and-continue, no second LLM call. */
export interface SISMValidationResult {
  ok: boolean;
  violations: SISMViolation[];
  sanitized?: SISMGenerationEnvelope;
  grounding?: SISMValidationGrounding;
}

/* ─── Streaming and telemetry ───────────────────────────────────────────── */

export type SISMEvent =
  | { type: "sources"; sources: ExternalSource[] }
  | { type: "images"; images: WebImage[] }
  | { type: "token"; text: string }
  | { type: "restart"; reason: SISMDegradationReason }
  | { type: "stage"; stage: SISMResearchStage }
  | { type: "done"; envelope: SISMGenerationEnvelope }
  | { type: "error"; error: string; partialText?: string; retryable: boolean };

export interface SISMTraceEvent {
  requestId: string;
  stage: SISMStage;
  elapsedMs: number;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  degraded?: SISMDegradationReason[];
}

export interface SISMProviderFinish {
  finishReason: string | null;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
}

/** Minimal Map-compatible cache contract used by Knowledge and Observability. */
export interface SISMCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  has(key: string): boolean;
  delete(key: string): boolean;
  clear(): void;
}

export interface SISMRateLimitDecision {
  allowed: boolean;
  reason?: string;
  resetsAt?: number;
}

export interface SISMRateLimiter {
  consume(userId: string, estimatedTokens: number): SISMRateLimitDecision;
}

/* ─── Budgets and policy ────────────────────────────────────────────────── */

/**
 * Shape only — values stay in configuration, not in contracts.
 * Per-user caps are generous during the public test week, with full logging.
 */
export interface SISMConfig {
  historyCharBudget: Record<ReasoningEffort, number>;
  casualHistoryCharBudget: number;
  documentCharBudget: Record<ReasoningEffort, number>;
  outputTokens: Record<ReasoningEffort, number>;
  casualOutputCap: number;
  maxEvidenceItems: number;
  maxEvidenceChars: number;
  maxMemoryItems: number;
  maxLlmCallsPerTurn: 1;
  searchCacheTtlMs: number;
  excerptCacheTtlMs: number;
  perUserRequestsPerDay: number;
  perUserTokensPerDay: number;
}

/* ─── System interfaces ─────────────────────────────────────────────────── */

export interface NLPSystem {
  analyse(
    query: string,
    recentTurns: string[],
    subjectTitle?: string,
    recentHistory?: SISMHistoryEntry[],
    effort?: ReasoningEffort,
    /** Route-level analysis computed against raw history; skips re-analysis. */
    precomputed?: QueryAnalysis
  ): SISMAnalysis;
}

export interface ContextAwarenessSystem {
  build(input: {
    request: SISMRequest;
    analysis: SISMAnalysis;
    budgetChars: number;
    /** Separate subject-excerpt budget; defaults to the history-leftover behaviour. */
    excerptBudgetChars?: number;
  }): SISMWorkingContext;
}

export interface MemorySystem {
  recall(input: {
    userId?: string;
    conversationId?: string;
    query: string;
    maxItems: number;
    includeUserContext?: boolean;
    subjectId?: string;
    subjectTitle?: string;
  }): Promise<SISMMemorySnapshot>;
  remember(input: {
    userId: string;
    fact: Omit<SISMConsentedFact, "id" | "userId" | "createdAt">;
  }): Promise<SISMConsentedFact>;
  forget(input: { userId: string; factId: string }): Promise<void>;
}

export interface KnowledgeSystem {
  retrieve(input: {
    analysis: SISMAnalysis;
    subjectContext?: SISMSubjectContext;
    allowWeb: boolean;
    effort: ReasoningEffort;
    evidenceBudget: number;
    /** Verified user identity for RLS-scoped database retrieval. */
    userId?: string;
    accessToken?: string;
    cache?: SISMCache<SISMEvidenceBundle>;
  }): Promise<SISMEvidenceBundle>;
}

export interface ResponseArchitectureSystem {
  plan(input: {
    analysis: SISMAnalysis;
    evidence: SISMEvidenceBundle;
    effort: ReasoningEffort;
    imagePermission?: ImagePermission;
  }): SISMResponsePlan;
}

export interface PersonalityAdaptationSystem {
  adapt(input: {
    analysis: SISMAnalysis;
    plan: SISMResponsePlan;
    preferences: SISMMemorySnapshot["preferences"];
  }): SISMStyleDirectives;
}

export interface ProviderGateway {
  stream(input: {
    messages: SISMHistoryEntry[];
    systemInstruction: string;
    effort: ReasoningEffort;
    abortSignal?: AbortSignal;
    /** Deterministic request complexity; complex turns route to NVIDIA. */
    complexity?: "simple" | "moderate" | "complex";
    /** Attached images; presence forces NVIDIA vision routing. */
    images?: Array<{ mimeType: string; base64: string; name?: string }>;
  }): AsyncGenerator<string, SISMProviderFinish, unknown>;
}

/** The ONLY system that performs LLM generation — exactly one call per turn. */
export interface IntelligenceSystem {
  generate(input: {
    request: SISMRequest;
    analysis: SISMAnalysis;
    context: SISMWorkingContext;
    memory: SISMMemorySnapshot;
    evidence: SISMEvidenceBundle;
    plan: SISMResponsePlan;
    images?: SISMImageBundle;
    style: SISMStyleDirectives;
    gateway: ProviderGateway;
  }): AsyncGenerator<SISMEvent, SISMGenerationEnvelope, unknown>;
}

export interface ValidatorSystem {
  validate(
    envelope: SISMGenerationEnvelope,
    context: SISMWorkingContext
  ): SISMValidationResult;
}

/** Central coordinator. Owns ordering, budgets, parallelism and degradation. */
export interface SISMOrchestrator {
  run(request: SISMRequest): AsyncGenerator<SISMEvent, void, unknown>;
}
