import Groq from "groq-sdk";
import { EFFORT_PROFILES, type EffortProfile } from "./effort.ts";

const groqClients = new Map<string, Groq>();

/** All configured Groq keys. Keys from different organisations have separate quotas. */
function getGroqKeys(): string[] {
  const keys = [
    process.env.GROQ_API_KEY,
    ...Array.from({ length: 4 }, (_, index) => process.env[`GROQ_API_KEY_${index + 2}`]),
  ];
  return keys.filter((key): key is string => Boolean(key?.trim()));
}

function buildAttempts(models: string[]): Array<{ key: string; model: string }> {
  const attempts: Array<{ key: string; model: string }> = [];
  for (const key of getGroqKeys()) {
    for (const model of models) attempts.push({ key, model });
  }
  return attempts;
}

function waitForRetry(seconds: number | null, signal?: AbortSignal): Promise<void> {
  const ms = Math.min(Math.max(seconds ?? 1, 1), 3) * 1000;
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    }
    signal?.addEventListener("abort", finish, { once: true });
  });
}

export class TutorRateLimitError extends Error {
  readonly retryAfterSeconds: number | null;
  constructor(retryAfterSeconds: number | null) {
    super(`Groq rate limit reached${retryAfterSeconds ? ` (retry in ${retryAfterSeconds}s)` : ""}`);
    this.name = "TutorRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isRateLimitError(error: unknown): boolean {
  return error instanceof TutorRateLimitError || /429|rate.?limit|tokens per (?:minute|day)|\bTPD\b|\bTPM\b/i.test(error instanceof Error ? error.message : String(error));
}

/** Raised when the provider stops with a token/safety limit before a full answer. */
export class TutorIncompleteError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Response incomplete: ${reason}`);
    this.name = "TutorIncompleteError";
    this.reason = reason;
  }
}

/** Errors worth retrying once before falling through to another model/provider. */
export function isTransientProviderError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return isRateLimitError(error) || /5\d\d|timeout|timed out|ECONNRESET|ECONNREFUSED|EPIPE|fetch failed|temporar|unavailable|overloaded|socket hang up/i.test(message);
}

/**
 * Groq's free tier is 8,000 tokens/minute. The SDK's default retry policy
 * (2 retries with exponential backoff) turns one 429 into a 20-second stall.
 * We disable it and fail over to the next model instantly instead.
 */
function getGroqClient(apiKey: string): Groq {
  let client = groqClients.get(apiKey);
  if (!client) {
    client = new Groq({ apiKey, maxRetries: 0 });
    groqClients.set(apiKey, client);
  }
  return client;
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
  /** Optional explicit attempt order. Default behaviour is unchanged when omitted. */
  modelOrder?: string[];
  effort?: EffortProfile;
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
  modelOrder,
  effort = EFFORT_PROFILES.medium,
  abortSignal,
  onTrace,
}: StreamTutorChatOptions): AsyncGenerator<string, void, unknown> {
  const startedAt = performance.now();
  const candidateModels = modelOrder?.length
    ? [...modelOrder]
    : [
        ...(preferredModel ? [preferredModel] : []),
        PRIMARY_MODEL,
        ...FALLBACK_MODELS,
      ].filter((value, index, array) => array.indexOf(value) === index);
  const attempts = buildAttempts(candidateModels);
  if (!attempts.length) throw new Error("GROQ_API_KEY is not configured in .env.local");

  const groqMessages = buildGroqMessages(messages, systemInstruction);
  let activeModel = candidateModels[0];
  let lastError: unknown = null;
  let streamResponse: Awaited<ReturnType<Groq["chat"]["completions"]["create"]>> | null = null;
  let sawRateLimit = false;
  let rateLimitWait: number | null = null;
  let previousKey: string | null = null;

  connectionAttempts:
  for (const { key, model } of attempts) {
    for (let retry = 0; retry < 2; retry++) {
      try {
        activeModel = model;
        // A brief pause when rotating keys respects the provider's retry hint.
        if (previousKey && previousKey !== key && sawRateLimit) {
          await waitForRetry(rateLimitWait, abortSignal);
        }
        previousKey = key;
        emitTrace(onTrace, { phase: "connection_start", elapsedMs: Math.round(performance.now() - startedAt), model });
        streamResponse = await getGroqClient(key).chat.completions.create(
          {
            model,
            messages: groqMessages,
            temperature: effort.temperature,
            max_tokens: effort.maxTokens,
            stream: true,
          },
          { signal: abortSignal }
        );
        emitTrace(onTrace, { phase: "connection_open", elapsedMs: Math.round(performance.now() - startedAt), model });
        break connectionAttempts;
      } catch (err) {
        if (abortSignal?.aborted || err instanceof TutorIncompleteError) throw err;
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
        if (!isRetryableError(err)) break connectionAttempts;
        // One short retry for transient 503/network failures before moving on.
        if (isTransientProviderError(err) && !isRateLimitError(err) && retry === 0) {
          await waitForRetry(1, abortSignal);
          continue;
        }
        console.warn(`Groq stream attempt failed on ${model}, trying next:`, err);
        continue connectionAttempts;
      }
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
  let finishReason: string | null = null;

  try {
    // The streaming response is an async iterable of chat completion chunks
    for await (const chunk of streamResponse as AsyncIterable<Groq.Chat.ChatCompletionChunk>) {
      if (abortSignal?.aborted) break;
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason) finishReason = String(choice.finish_reason);
      const text = choice?.delta?.content ?? "";
      if (text) {
        chunkCount += 1;
        if (chunkCount === 1) {
          emitTrace(onTrace, { phase: "first_chunk", elapsedMs: Math.round(performance.now() - startedAt), model: activeModel });
        }
        yield text;
      }
      if (choice?.finish_reason) break;
    }
    emitTrace(onTrace, { phase: "iterator_complete", elapsedMs: Math.round(performance.now() - startedAt), model: activeModel, error: finishReason || undefined });
    if (finishReason && !["stop", "end_turn"].includes(finishReason)) {
      throw new TutorIncompleteError(finishReason);
    }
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
  modelOrder,
  effort = EFFORT_PROFILES.medium,
  abortSignal,
}: StreamTutorParams): Promise<string> {
  const candidateModels = modelOrder?.length
    ? [...modelOrder]
    : [
        ...(preferredModel ? [preferredModel] : []),
        PRIMARY_MODEL,
        ...FALLBACK_MODELS,
      ].filter((value, index, array) => array.indexOf(value) === index);
  const attempts = buildAttempts(candidateModels);
  if (!attempts.length) throw new Error("GROQ_API_KEY is not configured in .env.local");

  const groqMessages = buildGroqMessages(messages, systemInstruction);
  let lastError: unknown = null;
  let sawRateLimit = false;
  let rateLimitWait: number | null = null;
  let previousKey: string | null = null;

  for (const { key, model } of attempts) {
    try {
      if (previousKey && previousKey !== key && sawRateLimit) {
        await waitForRetry(rateLimitWait, abortSignal);
      }
      previousKey = key;
      const response = await getGroqClient(key).chat.completions.create(
        {
          model,
          messages: groqMessages,
          temperature: effort.temperature,
          max_tokens: effort.maxTokens,
          stream: false,
        },
        { signal: abortSignal }
      );
      const choice = response.choices[0];
      const text = choice?.message?.content ?? "";
      const finish = choice?.finish_reason ? String(choice.finish_reason) : null;
      if (finish && !["stop", "end_turn"].includes(finish)) throw new TutorIncompleteError(finish);
      if (text.trim()) return text;
    } catch (err) {
      if (abortSignal?.aborted || err instanceof TutorIncompleteError) throw err;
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
