import Groq from "groq-sdk";

let groqClient: Groq | null = null;

export class TutorRateLimitError extends Error {
  readonly retryAfterSeconds: number | null;
  constructor(retryAfterSeconds: number | null) {
    super(`Groq rate limit reached${retryAfterSeconds ? ` (retry in ${retryAfterSeconds}s)` : ""}`);
    this.name = "TutorRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isRateLimitError(error: unknown): boolean {
  return error instanceof TutorRateLimitError || /429|rate.?limit|tokens per minute/i.test(error instanceof Error ? error.message : String(error));
}

/**
 * Groq's free tier is 8,000 tokens/minute. The SDK's default retry policy
 * (2 retries with exponential backoff) turns one 429 into a 20-second stall.
 * We disable it and fail over to the next model instantly instead.
 */
function getGroqClient(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured in .env.local");
  }
  if (!groqClient) {
    groqClient = new Groq({ apiKey, maxRetries: 0 });
  }
  return groqClient;
}

/** Extracts the provider's suggested wait from a 429 so the UI can say how long. */
function getRateLimitWaitSeconds(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const message = error instanceof Error ? error.message : String(error);
  const status = (error as { status?: number }).status;
  if (status !== 429 && !/429|rate.?limit|tokens per minute|\bTPM\b/i.test(message)) return null;
  const retryAfter = message.match(/try again in ([\d.]+)\s*s/i);
  if (retryAfter) return Math.ceil(Number(retryAfter[1]));
  const headers = (error as { headers?: Record<string, string> }).headers;
  const headerValue = headers?.["retry-after"] ?? headers?.["Retry-After"];
  if (headerValue && Number.isFinite(Number(headerValue))) return Math.ceil(Number(headerValue));
  return null;
}

const PRIMARY_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const FALLBACK_MODELS = ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"];

export interface ChatMessagePayload {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface StreamTutorParams {
  messages: ChatMessagePayload[];
  systemInstruction?: string;
  preferredModel?: string;
  abortSignal?: AbortSignal;
}

export interface StreamTutorChatOptions extends StreamTutorParams {
  onTrace?: (event: { phase: string; elapsedMs: number; model: string; error?: string }) => void;
}

function emitTrace(
  callback: StreamTutorChatOptions["onTrace"],
  event: { phase: string; elapsedMs: number; model: string; error?: string }
) {
  try { callback?.(event); } catch { /* timing instrumentation must not affect generation */ }
}

function buildGroqMessages(
  messages: ChatMessagePayload[],
  systemInstruction?: string
): Groq.Chat.ChatCompletionMessageParam[] {
  const result: Groq.Chat.ChatCompletionMessageParam[] = [];
  if (systemInstruction?.trim()) {
    result.push({ role: "system", content: systemInstruction.trim() });
  }
  for (const msg of messages) {
    if (msg.role === "system") continue;
    if (!msg.content.trim()) continue;
    result.push({
      role: msg.role === "assistant" ? "assistant" : "user",
      content: msg.content,
    });
  }
  return result;
}

function isRetryableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /429|503|504|temporar|unavailable|overloaded/i.test(message);
}

/**
 * Streams tokens from Groq Cloud using Llama 3.3 70B Versatile.
 * Drop-in replacement for the Gemini streamTutorChat generator.
 */
export async function* streamTutorChat({
  messages,
  systemInstruction,
  preferredModel,
  abortSignal,
  onTrace,
}: StreamTutorChatOptions): AsyncGenerator<string, void, unknown> {
  const groq = getGroqClient();
  const startedAt = performance.now();
  const candidateModels = [
    ...(preferredModel ? [preferredModel] : []),
    PRIMARY_MODEL,
    ...FALLBACK_MODELS,
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  const groqMessages = buildGroqMessages(messages, systemInstruction);
  let activeModel = candidateModels[0];
  let lastError: unknown = null;
  let streamResponse: Awaited<ReturnType<typeof groq.chat.completions.create>> | null = null;
  let sawRateLimit = false;
  let rateLimitWait: number | null = null;

  for (const model of candidateModels) {
    try {
      activeModel = model;
      emitTrace(onTrace, { phase: "connection_start", elapsedMs: Math.round(performance.now() - startedAt), model });
      streamResponse = await groq.chat.completions.create(
        {
          model,
          messages: groqMessages,
          temperature: 0.6,
          max_tokens: 2048,
          stream: true,
        },
        { signal: abortSignal }
      );
      emitTrace(onTrace, { phase: "connection_open", elapsedMs: Math.round(performance.now() - startedAt), model });
      break;
    } catch (err) {
      if (abortSignal?.aborted) throw err;
      lastError = err;
      const waitSeconds = getRateLimitWaitSeconds(err);
      if (waitSeconds !== null || isRateLimitError(err)) {
        sawRateLimit = true;
        if (waitSeconds !== null) rateLimitWait = waitSeconds;
      }
      emitTrace(onTrace, {
        phase: "stream_error",
        elapsedMs: Math.round(performance.now() - startedAt),
        model,
        error: err instanceof Error ? err.message : String(err),
      });
      if (!isRetryableError(err)) break;
      // No sleeping here: the next model has its own rate-limit bucket, so a
      // 429 on one model should become an answer from another within ~1s.
      console.warn(`Groq stream attempt failed on ${model}, trying next:`, err);
    }
  }

  if (!streamResponse) {
    if (sawRateLimit) throw new TutorRateLimitError(rateLimitWait);
    throw new Error(
      lastError instanceof Error
        ? `Groq API error: ${lastError.message}`
        : "Failed to connect to Groq API"
    );
  }

  let chunkCount = 0;

  try {
    // The streaming response is an async iterable of chat completion chunks
    for await (const chunk of streamResponse as AsyncIterable<Groq.Chat.ChatCompletionChunk>) {
      if (abortSignal?.aborted) break;
      const text = chunk.choices[0]?.delta?.content ?? "";
      if (!text) continue;
      chunkCount += 1;
      if (chunkCount === 1) {
        emitTrace(onTrace, { phase: "first_chunk", elapsedMs: Math.round(performance.now() - startedAt), model: activeModel });
      }
      yield text;
      if (chunk.choices[0]?.finish_reason) break;
    }
    emitTrace(onTrace, { phase: "iterator_complete", elapsedMs: Math.round(performance.now() - startedAt), model: activeModel });
  } catch (error) {
    emitTrace(onTrace, {
      phase: "stream_error",
      elapsedMs: Math.round(performance.now() - startedAt),
      model: activeModel,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

/**
 * Non-streaming single completion from Groq Cloud.
 * Drop-in replacement for the Gemini generateTutorChat function.
 */
export async function generateTutorChat({
  messages,
  systemInstruction,
  preferredModel,
  abortSignal,
}: StreamTutorParams): Promise<string> {
  const groq = getGroqClient();
  const candidateModels = [
    ...(preferredModel ? [preferredModel] : []),
    PRIMARY_MODEL,
    ...FALLBACK_MODELS,
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  const groqMessages = buildGroqMessages(messages, systemInstruction);
  let lastError: unknown = null;
  let sawRateLimit = false;
  let rateLimitWait: number | null = null;

  for (const model of candidateModels) {
    try {
      const response = await groq.chat.completions.create(
        {
          model,
          messages: groqMessages,
          temperature: 0.6,
          max_tokens: 2048,
          stream: false,
        },
        { signal: abortSignal }
      );
      const text = response.choices[0]?.message?.content ?? "";
      if (text.trim()) return text;
    } catch (err) {
      if (abortSignal?.aborted) throw err;
      lastError = err;
      const waitSeconds = getRateLimitWaitSeconds(err);
      if (waitSeconds !== null || isRateLimitError(err)) {
        sawRateLimit = true;
        if (waitSeconds !== null) rateLimitWait = waitSeconds;
      }
      if (!isRetryableError(err)) break;
      console.warn(`Groq generation failed on ${model}, trying next:`, err);
    }
  }

  if (sawRateLimit) throw new TutorRateLimitError(rateLimitWait);
  throw new Error(
    lastError instanceof Error
      ? `Groq API error: ${lastError.message}`
      : "Failed to get response from Groq API"
  );
}
