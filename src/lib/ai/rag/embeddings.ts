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
 */
export async function generateBatchEmbeddings(
  chunks: string[],
  preferredModel = "models/gemini-embedding-001"
): Promise<(number[] | null)[]> {
  const results: (number[] | null)[] = [];
  // Process in batches of 5 to respect rate limits
  const BATCH_SIZE = 5;

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const slice = chunks.slice(i, i + BATCH_SIZE);
    const promises = slice.map((c) => generateTextEmbedding(c, preferredModel));
    const batchResults = await Promise.all(promises);
    results.push(...batchResults);
  }

  return results;
}
