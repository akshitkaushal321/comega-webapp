/**
 * Academic Knowledge Base — RAG (Retrieval Augmented Generation) Architecture
 * Prepares Comega for vector search with Supabase + pgvector.
 */

export interface AcademicDocument {
  id: string;
  subjectId: string;
  filename: string;
  storageUrl?: string;
  mimeType: string;
  fileSizeBytes: number;
  pageCount: number;
  totalChunks: number;
  status: "pending" | "processing" | "indexed" | "failed";
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  subjectId: string;
  chunkIndex: number;
  content: string;
  contextualContent?: string;
  pageNumber: number;
  tokenCount?: number;
  embedding?: number[];
  metadata?: {
    sectionHeading?: string;
    hasEquations?: boolean;
    hasCodeBlock?: boolean;
  };
}

export interface SimilaritySearchResult {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  content: string;
  pageNumber: number;
  similarity: number; // Cosine similarity score [0.0 - 1.0]
  sectionHeading?: string;
  ftsRank?: number;
  vectorRank?: number;
  ftsRankPos?: number;
  rrfScore?: number;
}

export interface RAGSearchQuery {
  query: string;
  subjectId: string;
  /** Verified user id. Database retrieval is disabled without it. */
  userId?: string;
  /** Verified user access token; RLS is evaluated with this identity. */
  accessToken?: string;
  limit?: number;
  similarityThreshold?: number;
  /** Document titles referenced in follow-up context to prioritize in reranking. */
  preferredDocuments?: string[];
}

export interface RAGContext {
  formattedContext: string;
  matchedChunks: SimilaritySearchResult[];
  sourceCitations: {
    documentId: string;
    documentTitle: string;
    pageLocator: string;
    quote: string;
  }[];
  /** Set when database retrieval could not run; callers must not pretend it did. */
  degraded?: "not_authenticated" | "rpc_failed";
}
