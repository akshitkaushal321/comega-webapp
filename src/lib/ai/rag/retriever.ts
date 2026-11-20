import { RAGContext, RAGSearchQuery, SimilaritySearchResult } from "./types";
import { generateTextEmbedding } from "./embeddings";

/**
 * Interface for Supabase pgvector retrieval.
 * When Supabase environment variables are provided, this executes
 * `match_document_chunks` RPC via cosine similarity search.
 */
export async function retrieveRelevantChunks(
  params: RAGSearchQuery
): Promise<RAGContext> {
  const { query, limit = 4, similarityThreshold = 0.65 } = params;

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
          match_count: limit,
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
  const formattedContext = matchedChunks
    .map(
      (c) =>
        `[Source: ${c.documentTitle}, Page ${c.pageNumber}]\n${c.content}`
    )
    .join("\n\n---\n\n");

  const sourceCitations = matchedChunks.map((c) => ({
    documentId: c.documentId,
    documentTitle: c.documentTitle,
    pageLocator: `p. ${c.pageNumber}`,
    quote: c.content.slice(0, 150) + (c.content.length > 150 ? "..." : ""),
  }));

  return {
    formattedContext,
    matchedChunks,
    sourceCitations,
  };
}
