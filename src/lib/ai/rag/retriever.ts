import type { RAGContext, RAGSearchQuery, SimilaritySearchResult } from "./types.ts";
import { generateQueryEmbedding } from "./embeddings.ts";

/**
 * Canonical retrieval acceptance threshold. Single source of truth shared by
 * the retriever default and the Knowledge System (SISM) call sites.
 */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.45;

/**
 * Minimum keyword-overlap floor for keyword-only fallback acceptance. The
 * fallback is a last resort after threshold rejection, so it must not admit
 * weakly topical chunks through.
 */
const FALLBACK_MIN_OVERLAP = 0.2;

export interface HybridRRFOptions {
  k?: number;
  semanticWeight?: number;
  fullTextWeight?: number;
  limit?: number;
}

interface HybridCandidateRow {
  id: string;
  document_id: string;
  document_title?: string;
  content: string;
  page_number?: number;
  section_heading?: string;
  similarity?: number;
  fts_rank?: number;
  vector_rank?: number | null;
  fts_rank_pos?: number | null;
  rrf_score?: number;
}

/** Keyword-overlap strength between query and chunk content. */
export function keywordOverlap(query: string, content: string): number {
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2);
  if (!terms.length) return 0;
  const haystack = content.toLowerCase();
  const matched = terms.filter((term) => haystack.includes(term)).length;
  return matched / terms.length;
}

/**
 * Deterministic Reciprocal Rank Fusion (RRF) over separate semantic and
 * full-text candidate rankings: `w_s / (k + rank_s) + w_f / (k + rank_f)`.
 */
export function computeReciprocalRankFusion(
  semanticRanked: SimilaritySearchResult[],
  ftsRanked: SimilaritySearchResult[],
  options: HybridRRFOptions = {}
): SimilaritySearchResult[] {
  const k = options.k ?? 60;
  const semanticWeight = options.semanticWeight ?? 1.0;
  const fullTextWeight = options.fullTextWeight ?? 1.0;
  const limit = options.limit ?? 8;

  const byId = new Map<string, SimilaritySearchResult>();

  semanticRanked.forEach((chunk, idx) => {
    const rank = idx + 1;
    const prev = byId.get(chunk.chunkId);
    const rrfDelta = semanticWeight / (k + rank);
    byId.set(chunk.chunkId, {
      ...(prev ?? chunk),
      similarity: chunk.similarity,
      vectorRank: rank,
      rrfScore: (prev?.rrfScore ?? 0) + rrfDelta,
    });
  });

  ftsRanked.forEach((chunk, idx) => {
    const rank = idx + 1;
    const prev = byId.get(chunk.chunkId);
    const rrfDelta = fullTextWeight / (k + rank);
    byId.set(chunk.chunkId, {
      ...(prev ?? chunk),
      ftsRank: chunk.ftsRank ?? chunk.similarity,
      ftsRankPos: rank,
      rrfScore: (prev?.rrfScore ?? 0) + rrfDelta,
    });
  });

  return [...byId.values()]
    .sort((a, b) => (b.rrfScore ?? 0) - (a.rrfScore ?? 0) || b.similarity - a.similarity)
    .slice(0, limit);
}

/**
 * Deterministic multi-signal post-reranking for hybrid search results:
 * - Normalized relevance (RRF rank-normalized or cosine similarity)
 * - Keyword-overlap relevance boost
 * - Exact uppercase acronym & entity match boost
 * - Section-heading overlap boost
 * - Source-authority (document metadata) boost
 * - Recency decay when a stale year (< currentYear - 5) is dominant
 * - Content prefix deduplication
 *
 * All signals are combined through a single normalized final score so RRF-derived
 * and bonus-derived values never mix incompatible scales.
 */
export function postRerankHybridChunks(
  chunks: SimilaritySearchResult[],
  query: string,
  limit: number,
  options: { entities?: string[]; preferredDocuments?: string[]; now?: Date; similarityThreshold?: number } = {}
): SimilaritySearchResult[] {
  const acronyms = query.match(/\b[A-Z]{2,}[A-Z0-9-]*\b/g) ?? [];
  const entities = options.entities ?? [];
  const preferredDocs = (options.preferredDocuments ?? []).map((d) => d.toLowerCase());
  const currentYear = (options.now ?? new Date()).getUTCFullYear();
  const seenContent = new Set<string>();
  const maxRrf = chunks.reduce((max, chunk) => Math.max(max, chunk.rrfScore ?? 0), 0);

  const scored = chunks
    .map((chunk) => {
      // Normalize every signal onto a comparable [0, 1] relevance axis before
      // combining, so RRF-derived and bonus-derived scores never mix scales.
      const normalizedRelevance =
        chunk.rrfScore && maxRrf > 0 ? Math.min(1, (chunk.rrfScore ?? 0) / maxRrf) : Math.min(1, chunk.similarity);
      const overlap = keywordOverlap(query, chunk.content);
      const headingBonus =
        chunk.sectionHeading && keywordOverlap(query, chunk.sectionHeading) > 0 ? 0.05 : 0;
      const acronymBonus = acronyms.some((acr) => chunk.content.includes(acr)) ? 0.05 : 0;
      const entityBonus =
        entities.length > 0
          ? (entities.filter((ent) =>
              chunk.content.toLowerCase().includes(ent.toLowerCase()) ||
              (chunk.sectionHeading && chunk.sectionHeading.toLowerCase().includes(ent.toLowerCase()))
            ).length /
              entities.length) *
            0.05
          : 0;
      const authorityBonus =
        /\b(official|syllabus|lecture|specification|chapter|module)\b/i.test(chunk.documentTitle)
          ? 0.1
          : 0;
      const preferredDocBonus =
        preferredDocs.length > 0 &&
        preferredDocs.some((doc) => chunk.documentTitle.toLowerCase().includes(doc))
          ? 0.08
          : 0;

      // Mild recency decay only if the chunk explicitly anchors an old year without recent years
      const years = (chunk.content.match(/\b(19\d{2}|20\d{2})\b/g) ?? []).map(Number);
      const maxYear = years.length ? Math.max(...years) : currentYear;
      const recencyDecay = maxYear < currentYear - 5 ? -0.02 : 0;

      const finalScore =
        normalizedRelevance +
        overlap * 0.15 +
        headingBonus +
        acronymBonus +
        entityBonus +
        authorityBonus +
        preferredDocBonus +
        recencyDecay;

      return {
        chunk,
        finalScore,
        overlap,
        normalizedRelevance,
      };
    })
    .sort((a, b) => b.finalScore - a.finalScore);

  const threshold = options.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD;
  const accepted: SimilaritySearchResult[] = [];
  for (const entry of scored) {
    const fingerprint = entry.chunk.content.toLowerCase().replace(/\s+/g, " ").slice(0, 140);
    if (seenContent.has(fingerprint)) continue;
    seenContent.add(fingerprint);
    // Relevance floor: the hybrid RPC returns top-N regardless of quality.
    // Accept a chunk when its cosine similarity clears the threshold, when
    // keyword overlap alone is topical, or when it is the best-ranked chunk
    // (normalizedRelevance 1.0 by construction) with any topical signal.
    const relevant =
      entry.chunk.similarity >= threshold ||
      entry.overlap >= FALLBACK_MIN_OVERLAP ||
      (entry.normalizedRelevance >= 0.99 && entry.overlap > 0);
    if (!relevant && accepted.length > 0) continue;
    if (!relevant && entry.overlap === 0 && entry.chunk.similarity < threshold) continue;
    accepted.push(entry.chunk);
  }

  // Cross-document diversity: when multiple documents have relevant matches,
  // reserve 1 slot per distinct document first so a single long PDF does not
  // crowd out relevant evidence from other subject files.
  if (accepted.length <= 1 || limit <= 1) return accepted.slice(0, limit);
  const diverse: SimilaritySearchResult[] = [];
  const chosenIds = new Set<string>();
  const seenDocs = new Set<string>();
  for (const chunk of accepted) {
    if (diverse.length >= limit) break;
    if (!seenDocs.has(chunk.documentId)) {
      seenDocs.add(chunk.documentId);
      diverse.push(chunk);
      chosenIds.add(chunk.chunkId);
    }
  }
  for (const chunk of accepted) {
    if (diverse.length >= limit) break;
    if (!chosenIds.has(chunk.chunkId)) {
      diverse.push(chunk);
      chosenIds.add(chunk.chunkId);
    }
  }
  return diverse;
}

/**
 * Rerank retrieved chunks by relevance: cosine similarity plus keyword
 * overlap, then drop chunks that fall below the relevance threshold. This is a
 * deterministic, provider-free rerank over the candidates the vector store
 * returned — no extra LLM call is involved. When the hybrid score rejects every
 * candidate (sparse vector store, mistuned threshold), fall back to the
 * keyword-overlap ranking so retrieval stays useful. The fallback only accepts
 * chunks that clear a minimum topical-overlap floor so weak sources cannot
 * bypass the relevance filtering.
 */
export function rerankChunks(
  chunks: SimilaritySearchResult[],
  query: string,
  limit: number,
  similarityThreshold: number
): SimilaritySearchResult[] {
  const scored = chunks
    .map((chunk) => ({
      chunk,
      relevance: chunk.similarity + keywordOverlap(query, chunk.content) * 0.25,
    }))
    .sort((a, b) => b.relevance - a.relevance);
  const accepted = scored
    .filter((entry) => entry.relevance >= similarityThreshold)
    .slice(0, limit)
    .map((entry) => entry.chunk);
  if (accepted.length > 0) return accepted;

  const keywordRanked = chunks
    .map((chunk) => ({ chunk, overlap: keywordOverlap(query, chunk.content) }))
    .filter((entry) => entry.overlap >= FALLBACK_MIN_OVERLAP)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, limit);

  return keywordRanked.map((entry) => ({
    ...entry.chunk,
    similarity: Math.round(entry.overlap * 100) / 100,
  }));
}

/**
 * Drops chunks with no meaningful evidence link to the query: low cosine
 * similarity, negligible keyword overlap, and absent from the top of either
 * ranking. Top-ranked chunks from either ranking are always kept — this only
 * prunes the long weak tail that invites generic/hallucinated answers.
 */
export function filterWeakEvidence(
  chunks: SimilaritySearchResult[],
  query: string
): SimilaritySearchResult[] {
  return chunks.filter(
    (chunk) =>
      chunk.similarity >= 0.3 ||
      keywordOverlap(query, chunk.content) >= FALLBACK_MIN_OVERLAP ||
      (chunk.vectorRank !== undefined && chunk.vectorRank <= 3) ||
      (chunk.ftsRankPos !== undefined && chunk.ftsRankPos <= 3)
  );
}

/**
 * Interface for the canonical Supabase hybrid retrieval RPC
 * (`match_chunks_hybrid`, user-scoped 8-argument signature).
 *
 * There is exactly one supported RPC signature. The legacy
 * `match_document_chunks` fallback was removed because it bypassed hybrid RRF
 * scoring and could silently return subject-wide data. When the database cannot
 * be queried we return an explicitly degraded context instead of letting the
 * caller believe retrieval succeeded.
 */
export async function retrieveRelevantChunks(
  params: RAGSearchQuery
): Promise<RAGContext> {
  const { query, userId, accessToken, limit = 6 } = params;
  const candidateLimit = Math.max(limit * 3, 20);

  const empty = (degraded?: RAGContext["degraded"]): RAGContext => ({
    formattedContext: "",
    matchedChunks: [],
    sourceCitations: [],
    degraded,
  });

  // A subject id is not an authorization boundary: retrieval requires the
  // verified user's JWT so RLS and the RPC's `auth.uid()` check both apply.
  if (!userId || !accessToken) return empty("not_authenticated");

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) return empty("not_authenticated");

  // 1. Generate the query embedding (may be null if GEMINI_API_KEY is unset;
  // the RPC still performs the full-text half of the hybrid search).
  const queryEmbedding = await generateQueryEmbedding(query, `${userId}:${params.subjectId}`);

  const headers = {
    "Content-Type": "application/json",
    apikey: supabaseKey,
    Authorization: `Bearer ${accessToken}`,
  };

  let rows: HybridCandidateRow[] = [];
  try {
    // Exactly one canonical signature: p_user_id is explicit and the RPC also
    // verifies p_user_id = auth.uid() internally.
    const hybridRes = await fetch(`${supabaseUrl}/rest/v1/rpc/match_chunks_hybrid`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_user_id: userId,
        query_text: query,
        query_embedding: queryEmbedding,
        p_subject_id: params.subjectId,
        match_count: candidateLimit,
        rrf_k: 60,
        full_text_weight: 1.0,
        semantic_weight: 1.0,
      }),
    });

    if (!hybridRes.ok) {
      const detail = await hybridRes.text().catch(() => "");
      console.error("[rag] match_chunks_hybrid failed", hybridRes.status, detail.slice(0, 300));
      return empty("rpc_failed");
    }

    rows = (await hybridRes.json()) as HybridCandidateRow[];
  } catch (err) {
    console.error("[rag] match_chunks_hybrid request failed", err);
    return empty("rpc_failed");
  }

  // 2. Map rows and apply the deterministic post-rerank.
  const matchedChunks: SimilaritySearchResult[] = rows.map((row) => ({
    chunkId: row.id,
    documentId: row.document_id,
    documentTitle: row.document_title || "Course Material",
    content: row.content,
    pageNumber: row.page_number || 1,
    sectionHeading: row.section_heading,
    similarity: row.similarity ?? 0,
    ftsRank: row.fts_rank ?? 0,
    vectorRank: row.vector_rank ?? undefined,
    ftsRankPos: row.fts_rank_pos ?? undefined,
    rrfScore: row.rrf_score ?? 0,
  }));

  const reranked = postRerankHybridChunks(matchedChunks, query, limit, {
    similarityThreshold: params.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD,
    preferredDocuments: params.preferredDocuments,
  });
  const finalChunks = filterWeakEvidence(reranked, query);

  const formattedContext = finalChunks
    .map(
      (c) =>
        `[Source: ${c.documentTitle}, Page ${c.pageNumber}]\n${c.content}`
    )
    .join("\n\n---\n\n");

  const sourceCitations = finalChunks.map((c) => ({
    documentId: c.documentId,
    documentTitle: c.documentTitle,
    pageLocator: `p. ${c.pageNumber}`,
    quote: c.content.slice(0, 150) + (c.content.length > 150 ? "..." : ""),
  }));

  return {
    formattedContext,
    matchedChunks: finalChunks,
    sourceCitations,
  };
}
