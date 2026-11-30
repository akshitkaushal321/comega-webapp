import { GoogleGenAI } from "@google/genai";
import type { Part } from "@google/genai";
import { EFFORT_PROFILES, type EffortProfile } from "./effort.ts";
import { TutorIncompleteError } from "./groq.ts";

let genAIClient: GoogleGenAI | null = null;
let tutorGenAIClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in .env.local");
  }
  if (!genAIClient) {
    // Same reasoning as the tutor client: one quick retry, never the SDK's
    // five-attempt, 60-second-apart loop that can stall a request for minutes.
    genAIClient = new GoogleGenAI({
      apiKey,
      httpOptions: { retryOptions: { attempts: 2, initialDelay: 0.5, maxDelay: 2 } },
    });
  }
  return genAIClient;
}

/**
 * Tutor requests already fall back across several models, so the SDK's own
 * retry loop (5 attempts, up to 60s apart) only adds dead time: a 503 could
 * stall a reply for ~90 seconds before our fallback ever ran.
 */
function getTutorGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in .env.local");
  }
  if (!tutorGenAIClient) {
    tutorGenAIClient = new GoogleGenAI({
      apiKey,
      httpOptions: { retryOptions: { attempts: 1 } },
    });
  }
  return tutorGenAIClient;
}

export const SUPPORTED_MODELS = [
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
];

export interface ChatMessagePayload {
  role: "user" | "assistant" | "system";
  content: string;
  parts?: Part[];
}

export interface StreamTutorParams {
  messages: ChatMessagePayload[];
  systemInstruction?: string;
  preferredModel?: string;
  effort?: EffortProfile;
  abortSignal?: AbortSignal;
}

export type GeminiStreamTraceEvent = {
  phase: "connection_start" | "connection_open" | "first_chunk" | "iterator_complete" | "stream_error";
  elapsedMs: number;
  model: string;
  finishReason?: string;
  chunkCount?: number;
  error?: string;
};

export interface StreamTutorChatOptions extends StreamTutorParams {
  onTrace?: (event: GeminiStreamTraceEvent) => void;
}

function emitTrace(callback: StreamTutorChatOptions["onTrace"], event: GeminiStreamTraceEvent) {
  try { callback?.(event); } catch { /* timing instrumentation must not affect generation */ }
}

function withAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(new DOMException("The operation was aborted", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("The operation was aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/**
 * Normalizes messages into Gemini Content objects:
 * { role: "user" | "model", parts: [{ text: "..." }] }
 */
function formatContentsForGemini(messages: ChatMessagePayload[]) {
  return messages
    .filter((m) => m.role !== "system" && m.content.trim().length > 0)
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [...(m.content.trim() ? [{ text: m.content }] : []), ...(m.parts ?? [])],
    }));
}

/**
 * Streams tokens directly from Google Gemini API.
 * Automatically tries fallback models if the primary model encounters temporary rate limits or 503s.
 */
export async function* streamTutorChat({
  messages,
  systemInstruction,
  preferredModel,
  effort = EFFORT_PROFILES.medium,
  abortSignal,
  onTrace,
}: StreamTutorChatOptions): AsyncGenerator<string, void, unknown> {
  const ai = getTutorGeminiClient();
  const contents = formatContentsForGemini(messages);
  const streamStartedAt = performance.now();

  const candidateModels = [...new Set([...(preferredModel ? [preferredModel] : []), ...SUPPORTED_MODELS].filter(Boolean))];

  let streamResult = null;
  let lastError: unknown = null;
  let activeModel = candidateModels[0];

  for (const model of candidateModels) {
    try {
      const normalizedModel = model.startsWith("models/") ? model : `models/${model}`;
      activeModel = normalizedModel;
      emitTrace(onTrace, { phase: "connection_start", elapsedMs: Math.round(performance.now() - streamStartedAt), model: normalizedModel });
      streamResult = await withAbort(ai.models.generateContentStream({
        model: normalizedModel,
        contents,
        config: {
          systemInstruction: systemInstruction || undefined,
          temperature: effort.temperature,
          maxOutputTokens: effort.maxTokens,
          abortSignal,
        },
      }), abortSignal);
      emitTrace(onTrace, { phase: "connection_open", elapsedMs: Math.round(performance.now() - streamStartedAt), model: normalizedModel });

      // If connection succeeded, break model retry loop
      break;
    } catch (err) {
      if (abortSignal?.aborted) throw err;
      emitTrace(onTrace, { phase: "stream_error", elapsedMs: Math.round(performance.now() - streamStartedAt), model, chunkCount: 0, error: safeGeminiError(err) });
      lastError = err;
      console.warn(`Gemini stream attempt failed on ${model}, trying next candidate:`, err);
    }
  }

  if (!streamResult) {
    throw new Error(
      lastError instanceof Error
        ? `Gemini API error: ${lastError.message}`
        : "Failed to connect to Google Gemini API"
    );
  }

  const iterator = streamResult[Symbol.asyncIterator]();
  let chunkCount = 0;
  let completedBy = "iterator_done";
  try {
    while (true) {
      const { value, done } = await withAbort(iterator.next(), abortSignal);
      if (done) break;
      chunkCount += 1;
      if (chunkCount === 1) {
        emitTrace(onTrace, { phase: "first_chunk", elapsedMs: Math.round(performance.now() - streamStartedAt), model: activeModel, chunkCount });
      }
      if (value.text) yield value.text;
      // Gemini may provide the terminal candidate before the iterator closes.
      // Stop at that explicit completion signal so the API can send its SSE `done` event.
      const finishReason = value.candidates?.find((candidate) => candidate.finishReason)?.finishReason;
      if (finishReason) {
        completedBy = `finish_reason:${finishReason}`;
        if (!["STOP", "END_TURN"].includes(String(finishReason))) {
          throw new TutorIncompleteError(String(finishReason));
        }
        break;
      }
    }
    emitTrace(onTrace, { phase: "iterator_complete", elapsedMs: Math.round(performance.now() - streamStartedAt), model: activeModel, finishReason: completedBy.startsWith("finish_reason:") ? completedBy.slice("finish_reason:".length) : undefined, chunkCount });
  } catch (error) {
    emitTrace(onTrace, { phase: "stream_error", elapsedMs: Math.round(performance.now() - streamStartedAt), model: activeModel, chunkCount, error: safeGeminiError(error) });
    throw error;
  } finally {
    if ((abortSignal?.aborted || completedBy.startsWith("finish_reason:")) && iterator.return) {
      // Do not wait for a provider iterator that may remain open after a terminal chunk.
      void iterator.return(undefined).catch(() => undefined);
    }
  }
}

/**
 * Non-streaming single generation from Google Gemini API.
 */
export async function generateTutorChat({
  messages,
  systemInstruction,
  preferredModel,
  effort = EFFORT_PROFILES.medium,
  abortSignal,
}: StreamTutorParams): Promise<string> {
  const ai = getTutorGeminiClient();
  const contents = formatContentsForGemini(messages);

  const candidateModels = [...new Set([...(preferredModel ? [preferredModel] : []), ...SUPPORTED_MODELS].filter(Boolean))];

  let lastError: unknown = null;

  for (const model of candidateModels) {
    try {
      const normalizedModel = model.startsWith("models/") ? model : `models/${model}`;
      const response = await ai.models.generateContent({
        model: normalizedModel,
        contents,
        config: {
          systemInstruction: systemInstruction || undefined,
          temperature: effort.temperature,
          maxOutputTokens: effort.maxTokens,
          abortSignal,
        },
      });

      if (response.text) {
        return response.text;
      }
    } catch (err) {
      if (abortSignal?.aborted) throw err;
      lastError = err;
      console.warn(`Gemini generation failed on ${model}, trying next candidate:`, err);
    }
  }

  throw new Error(
    lastError instanceof Error
      ? `Gemini API error: ${lastError.message}`
      : "Failed to get response from Gemini API"
  );
}

function safeGeminiError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/AIza[\w-]{20,}/g, "[redacted]").slice(0, 240);
}
