import { GoogleGenAI } from "@google/genai";

let genAIInstance: GoogleGenAI | null = null;

function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!genAIInstance) {
    genAIInstance = new GoogleGenAI({ apiKey });
  }
  return genAIInstance;
}

export const EMBEDDING_MODELS = [
  "models/gemini-embedding-001",
  "models/gemini-embedding-2",
];

/**
 * Generates an embedding vector for academic text using Google Gemini Embedding API.
 * outputDimensionality is pinned to 768 to match the document_chunks vector(768)
 * column and the match_chunks_hybrid RPC parameter type. Without it the API
 * returns 3072-dim vectors that Postgres rejects, silently disabling DB RAG.
 */
export async function generateTextEmbedding(
  text: string,
  preferredModel = "models/gemini-embedding-001"
): Promise<number[] | null> {
  const ai = getGenAI();
  if (!ai || !text.trim()) return null;

  const modelsToTry = [preferredModel, ...EMBEDDING_MODELS.filter((m) => m !== preferredModel)];

  for (const model of modelsToTry) {
    try {
      const response = await ai.models.embedContent({
        model,
        contents: text.trim(),
        config: { outputDimensionality: 768 },
      });

      if (response.embeddings && response.embeddings.length > 0 && response.embeddings[0].values) {
        return response.embeddings[0].values;
      }
    } catch (err: unknown) {
      console.warn(`Embedding failed with ${model}:`, err instanceof Error ? err.message : err);
    }
  }

  return null;
}

/**
 * Batch generate embeddings for document chunks during PDF indexing.
 * Runs bounded-concurrency batches, then retries any failures twice with a
 * short backoff so transient provider/rate-limit errors don't silently leave
 * chunks unembedded (which would degrade retrieval to FTS-only for them).
 */
export async function generateBatchEmbeddings(
  chunks: string[],
  preferredModel = "models/gemini-embedding-001"
): Promise<(number[] | null)[]> {
  const results: (number[] | null)[] = new Array(chunks.length).fill(null);
  const ai = getGenAI();
  // Gemini accepts many texts per embedContent call (verified live: one call
  // returns one 768d vector per input). True batches cut a 100+ page ingest
  // from hundreds of round-trips to a handful; per-chunk fallback keeps the
  // old behaviour if the batch shape is ever rejected.
  const BATCH_SIZE = 20;

  const runBatch = async (indices: number[]): Promise<boolean> => {
    if (!ai || indices.length === 0) return false;
    try {
      const response = await ai.models.embedContent({
        model: preferredModel,
        contents: indices.map((index) => chunks[index]),
        config: { outputDimensionality: 768 },
      });
      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== indices.length) return false;
      indices.forEach((chunkIndex, offset) => {
        const values = embeddings[offset]?.values;
        results[chunkIndex] = values && values.length === 768 ? values : null;
      });
      return true;
    } catch {
      return false;
    }
  };

  const runPass = async (indices: number[]): Promise<void> => {
    for (let i = 0; i < indices.length; i += BATCH_SIZE) {
      const slice = indices.slice(i, i + BATCH_SIZE);
      if (await runBatch(slice)) continue;
      // Fallback: bounded-concurrency per-chunk calls with model fallback.
      for (let j = 0; j < slice.length; j += 5) {
        const subSlice = slice.slice(j, j + 5);
        const batchResults = await Promise.all(
          subSlice.map((chunkIndex) => generateTextEmbedding(chunks[chunkIndex], preferredModel))
        );
        subSlice.forEach((chunkIndex, offset) => {
          results[chunkIndex] = batchResults[offset] ?? null;
        });
      }
    }
  };

  const all = chunks.map((_, index) => index);
  await runPass(all);

  for (const delayMs of [300, 900]) {
    const failed = all.filter((index) => !results[index]?.length);
    if (!failed.length) break;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    await runPass(failed);
  }

  return results;
}

// ── Query embedding cache ──────────────────────────────────────────────
// Follow-up turns often embed the same (resolved) question repeatedly.
// The cache key MUST include the caller-supplied scope (user + subject) so
// one user's cached vector can never be served to another.

const QUERY_CACHE_TTL_MS = 5 * 60_000;
const QUERY_CACHE_MAX = 256;
const queryCache = new Map<string, { value: number[]; expiresAt: number }>();

export async function generateQueryEmbedding(
  text: string,
  cacheScope: string
): Promise<number[] | null> {
  const key = `${cacheScope}::${text.trim()}`;
  const hit = queryCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  if (hit) queryCache.delete(key);

  const value = await generateTextEmbedding(text);
  if (value) {
    if (queryCache.size >= QUERY_CACHE_MAX) {
      const oldest = queryCache.keys().next().value;
      if (oldest !== undefined) queryCache.delete(oldest);
    }
    queryCache.set(key, { value, expiresAt: Date.now() + QUERY_CACHE_TTL_MS });
  }
  return value;
}
