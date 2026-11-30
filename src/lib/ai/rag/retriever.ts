import type { RAGContext, RAGSearchQuery, SimilaritySearchResult } from "./types.ts";
import { generateTextEmbedding } from "./embeddings.ts";

/** Keyword-overlap strength between query and chunk content. */
export function keywordOverlap(query: string, content: string): number {
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2);
  if (!terms.length) return 0;
  const haystack = content.toLowerCase();
  const matched = terms.filter((term) => haystack.includes(term)).length;
  return matched / terms.length;
}

/**
 * Rerank retrieved chunks by relevance: cosine similarity plus keyword
 * overlap, then drop chunks that fall below the relevance threshold. This is a
 * deterministic, provider-free rerank over the candidates the vector store
 * returned — no extra LLM call is involved. When the hybrid score rejects every
 * candidate (sparse vector store, mistuned threshold), fall back to the
 * keyword-overlap ranking so retrieval stays useful.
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
    .filter((entry) => entry.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, limit);

  return keywordRanked.map((entry) => ({
    ...entry.chunk,
    similarity: Math.round(entry.overlap * 100) / 100,
  }));
}

/**
 * Interface for Supabase pgvector retrieval.
 * When Supabase environment variables are provided, this executes
 * `match_document_chunks` RPC via cosine similarity search.
 */
export async function retrieveRelevantChunks(
  params: RAGSearchQuery
): Promise<RAGContext> {
  const { query, limit = 4, similarityThreshold = 0.65 } = params;
  const candidateLimit = Math.max(limit, 6);

  // 1. Generate query embedding
  const queryEmbedding = await generateTextEmbedding(query);

  const matchedChunks: SimilaritySearchResult[] = [];

  // 2. Query Supabase pgvector table if configured
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (supabaseUrl && supabaseKey && queryEmbedding) {
    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/rpc/match_document_chunks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
        body: JSON.stringify({
          query_embedding: queryEmbedding,
          match_threshold: similarityThreshold,
          match_count: candidateLimit,
          p_subject_id: params.subjectId,
        }),
      });

      if (res.ok) {
        const rows = await res.json();
        for (const row of rows) {
          matchedChunks.push({
            chunkId: row.id,
            documentId: row.document_id,
            documentTitle: row.document_title || "Course Material",
            content: row.content,
            pageNumber: row.page_number || 1,
            similarity: row.similarity,
          });
        }
      }
    } catch (err) {
      console.warn("Supabase pgvector query failed:", err);
    }
  }

  // 3. Format citations and context string
  const finalChunks = rerankChunks(matchedChunks, query, limit, similarityThreshold);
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
