/**
 * SISM · System 4 — Knowledge System
 *
 * Unifies hybrid internal RAG (pgvector + FTS RRF via `src/lib/ai/rag/`, plus
 * chunked in-memory hybrid ranking for client-supplied subject files) and
 * corrective external research fallback into one Evidence contract.
 */

import type {
  KnowledgeSystem,
  SISMDecomposedSubQuery,
  SISMEvidence,
  SISMEvidenceBundle,
  SISMEvidenceConflict,
} from "@/types/sism";
import type { QueryAnalysis, ExternalSource } from "@/types/research";
import type { SimilaritySearchResult } from "../ai/rag/types.ts";
import { chunkDocumentText } from "../ai/rag/chunker.ts";
import {
  computeReciprocalRankFusion,
  keywordOverlap,
  postRerankHybridChunks,
  retrieveRelevantChunks,
  DEFAULT_SIMILARITY_THRESHOLD,
} from "../ai/rag/retriever.ts";
import { researchExternal } from "../ai/external-search.ts";

export interface KnowledgeSystemDeps {
  retrieveChunks?: typeof retrieveRelevantChunks;
  searchExternal?: typeof researchExternal;
  /** Optional pre-fetched web sources (e.g. from tutor route preflight). */
  initialSources?: ExternalSource[];
  /** Optional pre-fetched external queries (e.g. from tutor route preflight). */
  initialQueries?: string[];
  /**
   * True when the route preflight already ran web research and timed out.
   * Knowledge then skips its own duplicate search instead of making the
   * user wait through a second full provider budget before generation.
   */
  initialSearchAttempted?: boolean;
}

const MIN_LOCAL_EVIDENCE_SCORE = 0.015;

function hashKey(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 33) ^ value.charCodeAt(index);
  }
  return (hash >>> 0).toString(36);
}

function copyBundle(bundle: SISMEvidenceBundle): SISMEvidenceBundle {
  return {
    evidence: bundle.evidence.map((item) => ({ ...item })),
    sources: bundle.sources.map((item) => ({ ...item })),
    degraded: bundle.degraded,
  };
}

const LOCAL_CHUNK_CACHE_MAX = 48;
const localChunkCache = new Map<string, SimilaritySearchResult[]>();

function chunkLocalFiles(
  files: Array<{ name: string; content?: string }>,
  subjectId: string,
  subjectVersion = ""
): SimilaritySearchResult[] {
  const sig = files
    .map((f) => `${f.name}:${f.content?.length ?? 0}:${f.content ? hashKey(f.content.slice(0, 256)) : "0"}`)
    .join("|");
  const cacheKey = `${subjectId}:${subjectVersion}:${hashKey(sig)}`;
  const cached = localChunkCache.get(cacheKey);
  if (cached) return cached;

  const results: SimilaritySearchResult[] = [];

  files.forEach((file, fileIdx) => {
    const content = file.content?.trim();
    if (!content) return;
    const docId = `local-${fileIdx + 1}`;
    const chunks = chunkDocumentText(content, docId, subjectId, 1, {
      chunkSize: 800,
      chunkOverlap: 150,
      minChunkLength: 20,
    });

    if (chunks.length === 0) {
      results.push({
        chunkId: `chk-${docId}-0`,
        documentId: docId,
        documentTitle: file.name,
        content,
        pageNumber: 1,
        similarity: 0,
      });
      return;
    }

    for (const chunk of chunks) {
      results.push({
        chunkId: chunk.id,
        documentId: docId,
        documentTitle: file.name,
        content: chunk.content,
        pageNumber: chunk.pageNumber,
        sectionHeading: chunk.metadata?.sectionHeading,
        similarity: 0,
      });
    }
  });

  if (localChunkCache.size >= LOCAL_CHUNK_CACHE_MAX) {
    const oldest = localChunkCache.keys().next().value;
    if (oldest !== undefined) localChunkCache.delete(oldest);
  }
  localChunkCache.set(cacheKey, results);
  return results;
}

function rankLocalChunksHybrid(
  chunks: SimilaritySearchResult[],
  query: string,
  keyphrases: string[],
  limit: number,
  preferredDocuments?: string[]
): SimilaritySearchResult[] {
  if (!chunks.length) return [];

  const keywordScored = [...chunks]
    .map((chunk) => ({
      ...chunk,
      ftsRank: keywordOverlap(query, chunk.content),
    }))
    .sort((a, b) => (b.ftsRank ?? 0) - (a.ftsRank ?? 0));

  const headingAndPhraseQuery = keyphrases.join(" ") || query;
  const semanticProxyRanked = [...chunks]
    .map((chunk) => {
      const headingHit = chunk.sectionHeading
        ? keywordOverlap(headingAndPhraseQuery, chunk.sectionHeading)
        : 0;
      const bodyHit = keywordOverlap(headingAndPhraseQuery, chunk.content);
      return {
        ...chunk,
        similarity: Math.min(1, bodyHit * 0.75 + headingHit * 0.25),
      };
    })
    .sort((a, b) => b.similarity - a.similarity);

  const fused = computeReciprocalRankFusion(semanticProxyRanked, keywordScored, {
    limit: Math.max(limit * 2, 8),
  });
  return postRerankHybridChunks(fused, query, limit, { preferredDocuments });
}

export interface EvidenceSufficiency {
  sufficient: boolean;
  missingEntities: string[];
  lowTierOnly: boolean;
}

/**
 * Deterministic Evidence Sufficiency Grader:
 * Verifies whether decomposed entities/sub-queries have retrieved chunk or
 * Tier-1/Tier-2 source coverage before generation.
 */
export function gradeEvidenceSufficiency(params: {
  analysis: Parameters<KnowledgeSystem["retrieve"]>[0]["analysis"];
  evidence: SISMEvidence[];
  sources: ExternalSource[];
}): EvidenceSufficiency {
  const { analysis, evidence, sources } = params;
  const subQueries = analysis.decomposedSubQueries ?? [];
  const combinedHaystack = [
    ...evidence.map((e) => `${e.title} ${e.text}`),
    ...sources.map((s) => `${s.title} ${s.snippet}`),
  ]
    .join(" ")
    .toLowerCase();

  const missingEntities: string[] = [];
  for (const sq of subQueries) {
    const terms = sq.anchorTerms.length
      ? sq.anchorTerms
      : sq.entity.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
    const covered = terms.some((term) => combinedHaystack.includes(term));
    if (!covered) {
      missingEntities.push(sq.entity);
    }
  }

  const requiresAuthoritativeSources =
    analysis.routeClass === "DEEP_COMPARATIVE_ANALYSIS" ||
    analysis.routeClass === "FACT_CHECK";
  const hasTier1Or2 = sources.some((s) => s.authorityTier === 1 || s.authorityTier === 2);
  const lowTierOnly =
    requiresAuthoritativeSources && sources.length > 0 && !hasTier1Or2;

  const hasAnyEvidence = evidence.length > 0 || sources.length > 0;
  const sufficient = hasAnyEvidence && missingEntities.length === 0 && !lowTierOnly;

  return { sufficient, missingEntities, lowTierOnly };
}

export function selectSubQuestionDiverseSources(
  primary: ExternalSource[],
  secondary: ExternalSource[],
  subQueries: SISMDecomposedSubQuery[],
  maxCount: number
): ExternalSource[] {
  const seenUrls = new Set<string>();
  const pool: ExternalSource[] = [];
  for (const src of [...primary, ...secondary]) {
    const key = src.url.split("?")[0].split("#")[0].replace(/\/+$/, "").toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    pool.push(src);
  }
  pool.sort((a, b) => b.score - a.score);

  if (subQueries.length < 2) {
    return pool.slice(0, maxCount).map((s, idx) => ({ ...s, id: idx + 1 }));
  }

  const chosen: ExternalSource[] = [];
  const chosenUrls = new Set<string>();
  // First pass: guarantee best source per sub-question entity
  for (const sq of subQueries) {
    const terms = sq.anchorTerms.length
      ? sq.anchorTerms
      : sq.entity.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
    const best = pool.find((src) => {
      if (chosenUrls.has(src.url)) return false;
      const hay = `${src.title} ${src.snippet}`.toLowerCase();
      return terms.some((t) => hay.includes(t));
    });
    if (best) {
      chosen.push(best);
      chosenUrls.add(best.url);
    }
    if (chosen.length >= maxCount) break;
  }

  // Second pass: fill remaining slots by score
  for (const src of pool) {
    if (chosen.length >= maxCount) break;
    if (chosenUrls.has(src.url)) continue;
    chosen.push(src);
    chosenUrls.add(src.url);
  }

  return chosen.map((s, idx) => ({ ...s, id: idx + 1 }));
}

const CONFLICT_FIGURE_RE =
  /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(gpus?|nm|%|crore|lakh|million|billion|trillion|gw|mw|tb|gb)\b/gi;

/**
 * Detects numerical contradictions across retrieved sources for the same entity & unit
 * (e.g., Source 1 reporting 18,000 GPUs vs Source 2 reporting 38,313 GPUs).
 */
export function detectEvidenceConflicts(
  sources: ExternalSource[],
  subQueries: SISMDecomposedSubQuery[]
): SISMEvidenceConflict[] {
  if (sources.length < 2) return [];

  const buckets = new Map<
    string,
    Array<{ sourceId: number; value: string; num: string; publishedDate?: string; authorityTier?: number }>
  >();

  const entities = subQueries.map((sq) => sq.entity).filter(Boolean);

  for (const src of sources) {
    const text = `${src.title} ${src.snippet}`;
    const lower = text.toLowerCase();
    const matchedEntity =
      entities.find((ent) =>
        ent
          .toLowerCase()
          .split(/\s+/)
          .some((t) => t.length >= 3 && lower.includes(t))
      ) || "General";

    for (const match of text.matchAll(CONFLICT_FIGURE_RE)) {
      const rawNum = match[1].replace(/,/g, "");
      const unit = match[2].toLowerCase().replace(/s$/, "");
      const bucketKey = `${matchedEntity}::${unit}`;
      const list = buckets.get(bucketKey) ?? [];
      if (!list.some((item) => item.sourceId === src.id && item.num === rawNum)) {
        list.push({
          sourceId: src.id,
          value: match[0],
          num: rawNum,
          publishedDate: src.publishedDate,
          authorityTier: src.authorityTier,
        });
      }
      buckets.set(bucketKey, list);
    }
  }

  const conflicts: SISMEvidenceConflict[] = [];
  for (const [key, claims] of buckets.entries()) {
    const distinctNums = new Set(claims.map((c) => c.num));
    if (distinctNums.size >= 2) {
      const [entity, unit] = key.split("::");
      conflicts.push({
        entity,
        unit,
        claims: claims.map(({ sourceId, value, publishedDate, authorityTier }) => ({
          sourceId,
          value,
          publishedDate,
          authorityTier,
        })),
      });
    }
  }

  return conflicts.slice(0, 5);
}

function computeTier1Ratio(sources: ExternalSource[]): number {
  if (!sources.length) return 0;
  const tier1Count = sources.filter((s) => s.authorityTier === 1).length;
  return Math.round((tier1Count / sources.length) * 100) / 100;
}

/** Race a promise against a deadline; resolves null on timeout (never rejects). */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.then(
      (v) => v,
      () => null
    ),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

export function createKnowledgeSystem(deps: KnowledgeSystemDeps = {}): KnowledgeSystem {
  const retrieveChunksFn = deps.retrieveChunks ?? retrieveRelevantChunks;
  const searchExternalFn = deps.searchExternal ?? researchExternal;

  return {
    async retrieve({
      analysis,
      subjectContext,
      allowWeb,
      effort,
      evidenceBudget,
      userId,
      accessToken,
      cache,
    }) {
      const subjectId = subjectContext?.subjectId || "general";
      const subjectVersion = subjectContext?.subjectVersion || "v0";
      const preferredDocuments = subjectContext?.followUpDocumentHints;
      const files = subjectContext?.files ?? [];
      const chunkLimit = effort === "low" ? 3 : effort === "medium" ? 5 : 8;

      let rankedChunks: SimilaritySearchResult[] = [];
      let dbErrored = false;
      let cachedLocalChunks: SimilaritySearchResult[] | null = null;
      const getLocalChunks = () => {
        if (!cachedLocalChunks) {
          cachedLocalChunks = chunkLocalFiles(files, subjectId, subjectVersion);
        }
        return cachedLocalChunks;
      };

      // 1. Try Postgres hybrid RAG when a concrete subject is attached.
      if (subjectId && subjectId !== "general" && subjectId !== "chat-only") {
        try {
          const rag = await retrieveChunksFn({
            query: analysis.resolvedQuestion,
            subjectId,
            userId,
            accessToken,
            limit: chunkLimit,
            similarityThreshold: DEFAULT_SIMILARITY_THRESHOLD,
            preferredDocuments,
          });
          // 'not_authenticated' means retrieval was never attempted (guest or
          // offline preview), not that the database failed. Only a real RPC
          // failure degrades the bundle.
          if (rag.degraded === "rpc_failed") dbErrored = true;
          rankedChunks.push(...rag.matchedChunks);
        } catch (error) {
          dbErrored = true;
          console.warn("[sism] Postgres hybrid RAG failed:", error instanceof Error ? error.message : error);
        }
      }

      // 2. Chunk & rank client-supplied/unindexed subject files with hybrid RRF (never raw dump)
      if (files.length > 0) {
        const localChunks = getLocalChunks();
        const rankedLocal = rankLocalChunksHybrid(
          localChunks,
          analysis.resolvedQuestion,
          analysis.keyphrases,
          chunkLimit,
          preferredDocuments
        );
        rankedChunks = postRerankHybridChunks(
          [...rankedChunks, ...rankedLocal],
          analysis.resolvedQuestion,
          chunkLimit,
          { preferredDocuments }
        );
      }

      // 3. Deterministic Corrective RAG fallback on empty/low-confidence local retrieval
      const bestRrf = rankedChunks.reduce(
        (max, chunk) => Math.max(max, chunk.rrfScore ?? chunk.similarity * 0.03),
        0
      );
      let correctiveFallbackNeeded =
        analysis.requestKind === "research" &&
        (rankedChunks.length === 0 || bestRrf < MIN_LOCAL_EVIDENCE_SCORE || analysis.degraded === "low_confidence_analysis");

      if (correctiveFallbackNeeded && files.length > 0 && analysis.keyphrases.length > 0) {
        const broadenedQuery = analysis.keyphrases.join(" ");
        const localChunks = getLocalChunks();
        const broadened = rankLocalChunksHybrid(localChunks, broadenedQuery, analysis.keyphrases, chunkLimit, preferredDocuments);
        if (broadened.length > 0) {
          rankedChunks = broadened;
          const broadenedOverlap = keywordOverlap(broadenedQuery, broadened[0].content);
          if (broadenedOverlap >= 0.35) {
            correctiveFallbackNeeded = false;
          }
        }
      }

      // Pack ranked chunks into evidenceBudget
      const evidence: SISMEvidence[] = [];
      let usedChars = 0;
      rankedChunks.forEach((chunk, index) => {
        if (usedChars >= evidenceBudget && evidence.length > 0) return;
        const remaining = Math.max(200, evidenceBudget - usedChars);
        const headingPrefix = chunk.sectionHeading ? `[${chunk.sectionHeading}] ` : "";
        const text = `${headingPrefix}${chunk.content}`.slice(0, remaining);
        const sourceId = `local-${index + 1}`;
        evidence.push({
          id: chunk.chunkId || sourceId,
          kind: "local",
          title: chunk.documentTitle,
          text,
          sourceId,
          page: chunk.pageNumber || 1,
          score: chunk.rrfScore ?? chunk.similarity,
        });
        usedChars += text.length;
      });

      const bundle: SISMEvidenceBundle = {
        evidence,
        sources: deps.initialSources ? [...deps.initialSources] : [],
        searchQueries: deps.initialQueries ? [...deps.initialQueries] : [],
      };

      if (deps.initialSources?.length) {
        bundle.evidence.push(
          ...deps.initialSources.map((source) => ({
            id: `web-${source.id}`,
            kind: "web" as const,
            title: source.title,
            text: source.snippet,
            sourceId: `web-${source.id}`,
            url: source.url,
            score: source.score,
            publishedDate: source.publishedDate,
          }))
        );
      }

      if (dbErrored || (files.length > 0 && evidence.length === 0)) {
        bundle.degraded = "knowledge_unavailable";
      } else if (correctiveFallbackNeeded && files.length === 0 && !allowWeb && bundle.sources.length === 0) {
        bundle.degraded = "no_subject_documents";
      }

      const shouldRunWeb =
        analysis.requestKind === "research" &&
        bundle.sources.length === 0 &&
        (allowWeb || (correctiveFallbackNeeded && allowWeb));

      if (shouldRunWeb) {
        // User-scoped cache key: a shared process cache must never serve one
        // user's local evidence to another user asking the same question.
        const cacheKey = hashKey(`${userId || "guest"}|${analysis.resolvedQuestion}|${subjectId}|${subjectVersion}`);
        if (cache?.has(cacheKey)) return copyBundle(cache.get(cacheKey)!);

        try {
          const analysisForSearch: QueryAnalysis = {
            intent: analysis.intent,
            keyphrases: analysis.keyphrases,
            language: analysis.language,
            tone: analysis.tone,
            isFollowUp: analysis.isFollowUp,
            resolvedQuestion: analysis.resolvedQuestion,
            queries: analysis.queries,
          };
          const decomposedQueryStrings = analysis.decomposedSubQueries?.map((sq) => sq.query);
          const queriesToRun = decomposedQueryStrings?.length ? decomposedQueryStrings : analysis.queries;
          bundle.searchQueries = [...new Set([...(bundle.searchQueries ?? []), ...queriesToRun])];
          const result = await withTimeout(
            searchExternalFn({
              question: analysis.resolvedQuestion,
              subjectTitle: subjectContext?.subjectTitle || "",
              subjectId,
              effort,
              analysis: analysisForSearch,
              queries: decomposedQueryStrings,
            }),
            // Must exceed the slowest configured search budget (Exa auto 9s,
            // deep-lite 20s on high) or research silently returns nothing.
            // When route preflight already timed out, retry once with a short
            // bound instead of silently generating with no web evidence.
            deps.initialSearchAttempted
              ? effort === "high"
                ? 6_000
                : 4_000
              : effort === "high"
                ? 21_000
                : 10_000
          );
          if (!result) throw new Error("knowledge web search timed out");

          bundle.sources = result.sources;
          bundle.evidence.push(
            ...result.sources.map((source) => ({
              id: `web-${source.id}`,
              kind: "web" as const,
              title: source.title,
              text: source.snippet,
              sourceId: `web-${source.id}`,
              url: source.url,
              score: source.score,
              publishedDate: source.publishedDate,
            }))
          );
          if (result.sources.length > 0 && bundle.degraded === "no_subject_documents") {
            bundle.degraded = undefined;
          }
          cache?.set(cacheKey, copyBundle(bundle));
        } catch (error) {
          bundle.degraded = "search_unavailable";
          console.warn("[sism] knowledge search unavailable:", error instanceof Error ? error.message : error);
        }
      }

      // 4. Active Corrective Retrieval Loop (max 1 targeted retry pass)
      const sufficiency = gradeEvidenceSufficiency({
        analysis,
        evidence: bundle.evidence,
        sources: bundle.sources,
      });

      if (!sufficiency.sufficient && analysis.requestKind === "research") {
        let retried = false;

        // 4a. Targeted local retry for missing entities
        if (files.length > 0 && sufficiency.missingEntities.length > 0) {
          retried = true;
          const missingQuery = sufficiency.missingEntities.join(" ");
          const localChunks = getLocalChunks();
          const extraLocal = rankLocalChunksHybrid(
            localChunks,
            missingQuery,
            sufficiency.missingEntities,
            4,
            preferredDocuments
          );
          for (const chunk of extraLocal) {
            if (!bundle.evidence.some((e) => e.id === chunk.chunkId)) {
              bundle.evidence.push({
                id: chunk.chunkId,
                kind: "local",
                title: chunk.documentTitle,
                text: chunk.content.slice(0, 800),
                sourceId: `local-${bundle.evidence.length + 1}`,
                page: chunk.pageNumber || 1,
                score: chunk.rrfScore ?? chunk.similarity,
              });
            }
          }
        }

        // 4b. Targeted web retry for missing entities or primary-source verification
        if (allowWeb && !deps.initialSearchAttempted && (sufficiency.missingEntities.length > 0 || sufficiency.lowTierOnly)) {
          retried = true;
          const year = String(new Date().getUTCFullYear());
          const retryQueries =
            sufficiency.missingEntities.length > 0
              ? sufficiency.missingEntities
                  .slice(0, 3)
                  .map((entity) => `${entity} official figures ${year}`)
              : [`${analysis.resolvedQuestion.slice(0, 90)} official documentation specification ${year}`];
          bundle.searchQueries = [...new Set([...(bundle.searchQueries ?? []), ...retryQueries])];
          try {
            const retryResult = await withTimeout(
              searchExternalFn({
                question:
                  sufficiency.missingEntities.length > 0
                    ? sufficiency.missingEntities.join(" ")
                    : analysis.resolvedQuestion,
                subjectTitle: subjectContext?.subjectTitle || "",
                subjectId,
                effort,
                queries: retryQueries,
                analysis: {
                  intent: analysis.intent,
                  keyphrases: [...new Set([...sufficiency.missingEntities, ...analysis.keyphrases])],
                  language: analysis.language,
                  tone: analysis.tone,
                  isFollowUp: analysis.isFollowUp,
                  resolvedQuestion: analysis.resolvedQuestion,
                  queries: retryQueries,
                },
              }),
              effort === "high" ? 10_000 : 6_000
            );
            if (retryResult && retryResult.sources.length > 0) {
              const limit = 8;
              bundle.sources = selectSubQuestionDiverseSources(
                bundle.sources,
                retryResult.sources,
                analysis.decomposedSubQueries ?? [],
                limit
              );
              const nonWeb = bundle.evidence.filter((e) => e.kind !== "web");
              bundle.evidence = [
                ...nonWeb,
                ...bundle.sources.map((source) => ({
                  id: `web-${source.id}`,
                  kind: "web" as const,
                  title: source.title,
                  text: source.snippet,
                  sourceId: `web-${source.id}`,
                  url: source.url,
                  score: source.score,
                  publishedDate: source.publishedDate,
                })),
              ];
            }
          } catch {
            bundle.degraded = bundle.degraded ?? "search_unavailable";
          }
        }

        const postRetry = gradeEvidenceSufficiency({
          analysis,
          evidence: bundle.evidence,
          sources: bundle.sources,
        });
        bundle.retryTriggered = retried;
        bundle.missingEntities = postRetry.missingEntities;
        bundle.sufficient = postRetry.sufficient;
        if (!postRetry.sufficient && !bundle.degraded) {
          bundle.degraded = "knowledge_unavailable";
        }
      } else {
        bundle.retryTriggered = false;
        bundle.missingEntities = sufficiency.missingEntities;
        bundle.sufficient = sufficiency.sufficient;
      }

      bundle.tier1SourceRatio = computeTier1Ratio(bundle.sources);
      bundle.conflicts = detectEvidenceConflicts(
        bundle.sources,
        analysis.decomposedSubQueries ?? []
      );
      return bundle;
    },
  };
}
