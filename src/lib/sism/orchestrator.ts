/**
 * SISM — Central Orchestrator
 *
 * Owns ordering, parallel execution, budgets, degradation and tracing.
 * It never generates text itself and never calls an LLM directly.
 *
 * Step 3: wired to the seven systems via dependency injection, but NOT yet
 * connected to /api/tutor. The existing route remains authoritative.
 */

import { DEFAULT_SISM_CONFIG } from "./config.ts";
import { createImageRetrievalSystem } from "./image-search.ts";
import { classifyImagePermission } from "./image-permission.ts";
import { createRateLimiter } from "./limits.ts";
import { isVisuallyRelevant } from "./visual-relevance.ts";
import { createContextAwarenessSystem } from "./context.ts";
import { createIntelligenceSystem } from "./intelligence.ts";
import { createKnowledgeSystem } from "./knowledge.ts";
import { createMemorySystem } from "./memory.ts";
import { createNLPSystem } from "./nlp.ts";
import { createPersonalityAdaptationSystem } from "./personality.ts";
import { createResponseArchitectureSystem } from "./planner.ts";
import { createValidatorSystem } from "./validator.ts";
import type {
  ContextAwarenessSystem,
  IntelligenceSystem,
  KnowledgeSystem,
  MemorySystem,
  NLPSystem,
  PersonalityAdaptationSystem,
  ProviderGateway,
  ResponseArchitectureSystem,
  SISMAnalysis,
  SISMEvent,
  SISMRequest,
  SISMStage,
  SISMWorkingContext,
  SISMEvidenceBundle,
  SISMMemorySnapshot,
  SISMOrchestrator,
  SISMConfig,
  ImageRetrievalSystem,
  SISMImageBundle,
  SISMCache,
  SISMRateLimiter,
  SISMDegradationReason,
  SISMRetrievalMode,
  SISMTurnTelemetry,
  ValidatorSystem,
} from "@/types/sism";

export interface SISMOrchestratorDependencies {
  /** The only layer allowed to call a model provider. Supplied in step 4. */
  gateway: ProviderGateway;
  nlp?: NLPSystem;
  context?: ContextAwarenessSystem;
  memory?: MemorySystem;
  knowledge?: KnowledgeSystem;
  imageSearch?: ImageRetrievalSystem;
  planner?: ResponseArchitectureSystem;
  personality?: PersonalityAdaptationSystem;
  intelligence?: IntelligenceSystem;
  validator?: ValidatorSystem;
  config?: SISMConfig;
  cache?: SISMCache<SISMEvidenceBundle>;
  limiter?: SISMRateLimiter;
  onTelemetry?: (telemetry: SISMTurnTelemetry) => void;
}

function fallbackAnalysis(request: SISMRequest): SISMAnalysis {
  return {
    language: "en",
    script: "latin",
    tone: "neutral",
    intent: "general",
    keyphrases: request.message.toLowerCase().match(/\b[a-z][a-z0-9-]{2,}\b/g)?.slice(0, 8) || [],
    isFollowUp: false,
    resolvedQuestion: request.message,
    queries: [request.message],
    requestKind: "conversation",
    ambiguity: true,
    confidence: 0,
    degraded: "low_confidence_analysis",
  };
}

function fallbackContext(request: SISMRequest, analysis: SISMAnalysis): SISMWorkingContext {
  return {
    messages: [],
    subjectExcerpt: "",
    studentSnapshot: request.studentData || "",
    references: analysis.keyphrases,
    charBudgetUsed: 0,
    traceReason: "degraded",
    degraded: "history_truncated",
  };
}

function fallbackMemory(): SISMMemorySnapshot {
  return {
    preferences: {},
    summaries: [],
    consentedFacts: [],
    degraded: "memory_unavailable",
  };
}

function fallbackKnowledge(): SISMEvidenceBundle {
  return { evidence: [], sources: [], degraded: "knowledge_unavailable" };
}

function fallbackImages(): SISMImageBundle {
  return { images: [], degraded: "images_unavailable" };
}

export function createSISMOrchestrator(deps: SISMOrchestratorDependencies): SISMOrchestrator {
  const nlp = deps.nlp ?? createNLPSystem();
  const contextSystem = deps.context ?? createContextAwarenessSystem();
  const memory = deps.memory ?? createMemorySystem();
  const knowledge = deps.knowledge ?? createKnowledgeSystem();
  const imageSearch = deps.imageSearch ?? createImageRetrievalSystem();
  const planner = deps.planner ?? createResponseArchitectureSystem();
  const personality = deps.personality ?? createPersonalityAdaptationSystem();
  const intelligence = deps.intelligence ?? createIntelligenceSystem();
  const validator = deps.validator ?? createValidatorSystem();
  const config = deps.config ?? DEFAULT_SISM_CONFIG;
  const cache = deps.cache ?? new Map<string, SISMEvidenceBundle>();
  const limiter = deps.limiter ?? createRateLimiter(config);

  const trace = (
    stage: SISMStage,
    startedAt: number,
    requestId: string,
    extra: Record<string, unknown> = {}
  ) => {
    console.info(
      "[sism-trace]",
      JSON.stringify({
        requestId,
        stage,
        elapsedMs: Math.round(performance.now() - startedAt),
        ...extra,
      })
    );
  };

  return {
    async *run(request: SISMRequest): AsyncGenerator<SISMEvent, void, unknown> {
      const runStartedAt = performance.now();
      const { requestId } = request;

      // 0 · Research activity stages — the UI renders the latest stage until the
      // next one arrives, so a stage is never shown as completed before its
      // operation finished.
      yield { type: "stage", stage: "understanding" };

      // 0 · Fair-use gate. Cheap, early, and never counts a rejected request.
      if (request.userId) {
        const estimatedTokens = Math.ceil(
          (request.message.length +
            (request.studentData?.length || 0) +
            (request.subjectContext?.files.reduce(
              (total, file) => total + (file.content?.length || 0),
              0
            ) || 0)) /
            4
        );
        const decision = limiter.consume(request.userId, estimatedTokens);
        if (!decision.allowed) {
          trace("validate", runStartedAt, requestId, { limited: true });
          yield {
            type: "error",
            error: decision.reason || "You've reached today's free study quota.",
            retryable: false,
          };
          return;
        }
      }

      // 1 · NLP — the single source of truth for analysis.
      let analysis: SISMAnalysis;
      const nlpStartedAt = performance.now();
      try {
        const recentQuestions = request.history
          .filter((entry) => entry.role === "user")
          .slice(-3)
          .map((entry) => entry.content);
        analysis = nlp.analyse(
          request.message,
          recentQuestions,
          request.subjectContext?.subjectTitle || "",
          request.history,
          request.effort
        );
        if (request.emotionalContext) {
          analysis.emotion = request.emotionalContext.emotion;
          analysis.emotionalSignal = request.emotionalContext.emotionalSignal;
          analysis.adaptiveProfile = request.emotionalContext.adaptiveProfile;
        }
      } catch (error) {
        console.warn("[sism] NLP failed, using deterministic fallback:", error);
        analysis = fallbackAnalysis(request);
      }
      trace("nlp", nlpStartedAt, requestId, { confidence: analysis.confidence });
      yield { type: "stage", stage: "retrieval" };

      // 2 · Independent stages run in parallel and degrade independently.
      const historyBudget =
        analysis.requestKind === "conversation"
          ? Math.min(config.casualHistoryCharBudget, config.historyCharBudget[request.effort])
          : config.historyCharBudget[request.effort];

      // Image permission is classified first and kept separate from retrieval
      // and ranking. Only allowed intents may fetch images, and only the exact
      // entities from that decision are passed to the retrieval system. The
      // fetch itself is driven by the intent decision — allowed study intents
      // automatically request two visuals, with no explicit image request
      // needed and no token cost to the model.
      const imagePermission = classifyImagePermission({
        message: request.message,
        analysis,
        history: request.history,
      });
      const wantsImages = imagePermission.allowed;
      const imageQuery = imagePermission.entities.length
        ? imagePermission.entities.join(" ")
        : analysis.resolvedQuestion;
      const imageCount = imagePermission.suggestedCount ?? 2;
      trace("images", runStartedAt, requestId, {
        permission: imagePermission.reason,
        entities: imagePermission.entities,
        count: imageCount,
      });

      const retrievalStartedAt = performance.now();
      const [contextResult, memoryResult, knowledgeResult, imageResult] = await Promise.allSettled([
        Promise.resolve().then(() =>
          contextSystem.build({ request, analysis, budgetChars: historyBudget })
        ),
        memory.recall({ userId: request.userId, query: analysis.resolvedQuestion, maxItems: config.maxMemoryItems }),
        knowledge.retrieve({
          analysis,
          subjectContext: request.subjectContext,
          allowWeb: request.allowExternalResearch,
          effort: request.effort,
          evidenceBudget: config.maxEvidenceChars,
          cache,
        }),
        wantsImages
          ? imageSearch.search({
              query: imageQuery,
              count: imageCount,
              abortSignal: request.abortSignal,
              requiredGroups: imagePermission.entityGroups,
              visualKind: imagePermission.visualKind,
              effort: request.effort,
            })
          : Promise.resolve<SISMImageBundle>({ images: [] }),
      ]);

      const workingContext =
        contextResult.status === "fulfilled" ? contextResult.value : fallbackContext(request, analysis);
      const memorySnapshot = memoryResult.status === "fulfilled" ? memoryResult.value : fallbackMemory();
      const evidence =
        knowledgeResult.status === "fulfilled" ? knowledgeResult.value : fallbackKnowledge();
      const images = imageResult.status === "fulfilled" ? imageResult.value : fallbackImages();
      const retrievalLatencyMs = Math.round(performance.now() - retrievalStartedAt);

      trace("context", runStartedAt, requestId, { reason: workingContext.traceReason });
      trace("memory", runStartedAt, requestId, { degraded: memorySnapshot.degraded });
      trace("knowledge", runStartedAt, requestId, {
        evidenceItems: evidence.evidence.length,
        sources: evidence.sources.length,
        degraded: evidence.degraded,
      });
      trace("images", runStartedAt, requestId, {
        count: images.images.length,
        degraded: images.degraded,
      });

      if (evidence.sources.length) {
        yield { type: "sources", sources: evidence.sources };
      }
      if (images.images.length) {
        yield { type: "images", images: images.images };
      }

      // Retrieval has finished — the retrieved sources entered evaluation.
      yield { type: "stage", stage: "evaluating" };

      // 3 · Deterministic planning and style mapping.
      const plan = planner.plan({
        analysis,
        evidence,
        effort: request.effort,
        imagePermission,
      });
      const style = personality.adapt({
        analysis,
        plan,
        preferences: memorySnapshot.preferences,
      });
      trace("plan", runStartedAt, requestId, { sections: plan.sections.length });
      trace("personality", runStartedAt, requestId, { tone: style.tone });

      // 4 · Exactly one generation call through the injected gateway. The
      // response preparation stage begins with the first streamed token.
      const validationContext =
        workingContext.degraded || !evidence.degraded
          ? workingContext
          : { ...workingContext, degraded: evidence.degraded };
      let receivedDone = false;
      let unsupportedSentenceCount = 0;
      let ungroundedClaimStripped = false;
      let outputChars = 0;
      const generateStartedAt = performance.now();
      yield { type: "stage", stage: "preparing" };
      try {
        const stream = intelligence.generate({
          request,
          analysis,
          context: workingContext,
          memory: memorySnapshot,
          evidence,
          plan,
          images,
          style,
          gateway: deps.gateway,
        });

        for await (const event of stream) {
          if (event.type === "token") {
            outputChars += event.text.length;
            yield event;
          } else if (event.type === "done") {
            receivedDone = true;
            // The deterministic validator just ran on the generated response —
            // surface the post-generation verification stage before handing the
            // (possibly sanitized) envelope back.
            yield { type: "stage", stage: "verifying" };
            outputChars = Math.max(outputChars, event.envelope.body.length);
            const validation = validator.validate(event.envelope, validationContext);
            unsupportedSentenceCount = validation.grounding?.unsupportedCount ?? 0;
            ungroundedClaimStripped = validation.violations.some((v) =>
              v.detail.includes("Downgraded")
            );
            if (validation.sanitized) {
              if (validation.violations.length > 0) {
                trace("validate_output", runStartedAt, requestId, {
                  violations: validation.violations.length,
                  groundingConfidence: validation.grounding?.confidence,
                });
              }
              if (validation.sanitized.sources) {
                yield { type: "sources", sources: validation.sanitized.sources };
              }
              yield { type: "done", envelope: validation.sanitized };
            } else if (validation.grounding) {
              yield {
                type: "done",
                envelope: { ...event.envelope, grounding: validation.grounding },
              };
            } else {
              yield event;
            }
          } else {
            yield event;
          }
        }
        trace("generate", generateStartedAt, requestId, { completed: receivedDone });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[sism] generation failed:", message);
        yield { type: "error", error: message, retryable: true };
      }

      const llmLatencyMs = Math.round(performance.now() - generateStartedAt);
      const totalLatencyMs = Math.round(performance.now() - runStartedAt);
      const hasLocal = evidence.evidence.some((item) => item.kind === "local");
      const hasWeb = evidence.sources.length > 0 || evidence.evidence.some((item) => item.kind === "web");
      const retrievalMode: SISMRetrievalMode =
        hasLocal && hasWeb ? "hybrid+web" : hasWeb ? "external_web" : "internal_hybrid";
      const degradedReasons = [
        ...new Set(
          [
            analysis.degraded,
            workingContext.degraded,
            memorySnapshot.degraded,
            evidence.degraded,
            images.degraded,
            ungroundedClaimStripped ? ("ungrounded_claim_stripped" as const) : undefined,
          ].filter((r): r is SISMDegradationReason => Boolean(r))
        ),
      ];
      const inputChars =
        request.message.length +
        workingContext.charBudgetUsed +
        evidence.evidence.reduce((sum, item) => sum + item.text.length, 0);
      const estimatedTokenCostUsd =
        Math.round(((inputChars / 4) * 0.00000035 + (outputChars / 4) * 0.0000014) * 1_000_000) /
        1_000_000;

      const telemetry: SISMTurnTelemetry = {
        requestId,
        intent_route: analysis.routeClass ?? "SIMPLE_EXPLAINER",
        sub_queries_count: analysis.decomposedSubQueries?.length ?? analysis.queries.length,
        retrieval_mode: retrievalMode,
        retry_triggered: Boolean(evidence.retryTriggered),
        degraded_reasons: degradedReasons,
        tier1_source_ratio: evidence.tier1SourceRatio ?? 0,
        unsupported_sentence_count: unsupportedSentenceCount,
        retrieval_latency_ms: retrievalLatencyMs,
        llm_latency_ms: llmLatencyMs,
        total_latency_ms: totalLatencyMs,
        estimated_token_cost_usd: estimatedTokenCostUsd,
        allowExternalResearch: request.allowExternalResearch,
        externalSearchQueries: evidence.searchQueries ?? [],
        externalChunksCount: evidence.sources.length,
        topExternalSources: evidence.sources.slice(0, 3).map((s) => ({
          url: s.url,
          snippet: s.snippet.slice(0, 220),
        })),
      };
      console.info("[sism_trace]", JSON.stringify(telemetry));
      deps.onTelemetry?.(telemetry);

      if (!receivedDone) {
        trace("persist", runStartedAt, requestId, { outcome: "incomplete" });
      }
    },
  };
}
