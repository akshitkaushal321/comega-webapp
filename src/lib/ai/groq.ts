/**
 * Backward-compatible tutor chat helpers.
 *
 * Historically this module talked to Groq directly. It now delegates to the
 * provider router (`provider-router.ts`), which owns the Groq/NVIDIA routing
 * rules, key rotation, retries and controlled cross-provider fallback:
 *  - Normal text → Groq `openai/gpt-oss-120b` (fallback: NVIDIA).
 *  - Complex/high-effort reasoning → NVIDIA Nemotron (fallback: Groq).
 *  - Images → NVIDIA Nemotron VL (Groq GPT-OSS rejects multimodal content).
 *
 * Exported names and error classes are preserved so existing callers
 * (tutor route, assessment, knowledge cards, Gemini helper) keep working.
 * `preferredModel`/`modelOrder` are accepted for compatibility but ignored:
 * routing is provider-level now, not model-list level.
 */

import { EFFORT_PROFILES, type EffortProfile, type ReasoningEffort } from "./effort.ts";
import {
  AiProviderError,
  generateRoutedChat,
  streamRoutedChat,
  type ProviderImage,
  type ProviderTraceEvent,
  type RoutedMessage,
} from "./provider-router.ts";

export class TutorRateLimitError extends Error {
  readonly retryAfterSeconds: number | null;
  constructor(retryAfterSeconds: number | null) {
    super(`AI provider rate limit reached${retryAfterSeconds ? ` (retry in ${retryAfterSeconds}s)` : ""}`);
    this.name = "TutorRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isRateLimitError(error: unknown): boolean {
  if (error instanceof TutorRateLimitError) return true;
  if (error instanceof AiProviderError && error.status === 429) return true;
  return /429|rate.?limit|tokens per (?:minute|day)|\bTPD\b|\bTPM\b/i.test(error instanceof Error ? error.message : String(error));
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

/** Errors worth retrying/falling back before any token was delivered. */
export function isTransientProviderError(error: unknown): boolean {
  if (error instanceof AiProviderError) {
    return error.retryable || error.status === 429 || (error.status !== undefined && error.status >= 500);
  }
  const message = error instanceof Error ? error.message : String(error);
  return isRateLimitError(error) || /5\d\d|timeout|timed out|ECONNRESET|ECONNREFUSED|EPIPE|fetch failed|temporar|unavailable|overloaded|socket hang up/i.test(message);
}

export interface ChatMessagePayload {
  role: "user" | "assistant" | "system";
  content: string;
  /** Legacy Gemini-style parts. Image inlineData is forwarded to NVIDIA. */
  parts?: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
    | { fileData?: unknown }
    | Record<string, unknown>
  >;
  images?: ProviderImage[];
}

export interface StreamTutorParams {
  messages: ChatMessagePayload[];
  systemInstruction?: string;
  /** @deprecated Provider router decides routing; kept for compatibility. */
  preferredModel?: string;
  /** @deprecated Provider router decides routing; kept for compatibility. */
  modelOrder?: string[];
  effort?: EffortProfile;
  effortLevel?: ReasoningEffort;
  complexity?: "simple" | "moderate" | "complex";
  requiresVision?: boolean;
  preferNvidia?: boolean;
  abortSignal?: AbortSignal;
}

export interface StreamTutorChatOptions extends StreamTutorParams {
  onTrace?: (event: { phase: string; elapsedMs: number; model: string; error?: string }) => void;
}

function toRoutedMessages(messages: ChatMessagePayload[]): { routed: RoutedMessage[]; requiresVision: boolean } {
  let requiresVision = false;
  const routed: RoutedMessage[] = [];
  for (const message of messages) {
    const images: ProviderImage[] = [...(message.images ?? [])];
    for (const part of message.parts ?? []) {
      const inline = (part as { inlineData?: { mimeType?: string; data?: string } }).inlineData;
      if (inline?.mimeType && inline.data) {
        if (inline.mimeType.startsWith("image/")) {
          images.push({ mimeType: inline.mimeType, base64: inline.data });
        }
        // Raw PDFs are not sent to any chat provider (NVIDIA rejected every
        // document part format in live probes). Callers extract PDF text first.
      }
    }
    if (images.length) requiresVision = true;
    routed.push({
      role: message.role,
      content: message.content ?? "",
      ...(images.length ? { images } : {}),
    });
  }
  return { routed, requiresVision };
}

function adaptTrace(
  onTrace: StreamTutorChatOptions["onTrace"]
): ((event: ProviderTraceEvent) => void) | undefined {
  if (!onTrace) return undefined;
  return (event) => {
    try {
      onTrace({
        phase: event.phase,
        elapsedMs: event.elapsedMs,
        model: event.model ?? "",
        error: event.error,
      });
    } catch {
      // Instrumentation must never affect generation.
    }
  };
}

function translateError(error: unknown): unknown {
  if (error instanceof AiProviderError && error.status === 429) {
    return new TutorRateLimitError(error.retryAfterSeconds ?? null);
  }
  return error;
}

function assertComplete(finishReason: string | null | undefined): void {
  if (finishReason && !["stop", "end_turn", "tool_calls"].includes(finishReason)) {
    throw new TutorIncompleteError(finishReason);
  }
}

/**
 * Streams tokens through the provider router (Groq primary for normal text,
 * NVIDIA for complex/high-effort/vision, controlled fallback before the
 * first token only).
 */
export async function* streamTutorChat({
  messages,
  systemInstruction,
  effort = EFFORT_PROFILES.medium,
  effortLevel,
  complexity,
  requiresVision,
  preferNvidia,
  abortSignal,
  onTrace,
}: StreamTutorChatOptions): AsyncGenerator<string, void, unknown> {
  const { routed, requiresVision: hasImages } = toRoutedMessages(messages);
  try {
    const iterator = streamRoutedChat({
      messages: routed,
      systemInstruction,
      effort,
      effortLevel,
      complexity,
      requiresVision: requiresVision || hasImages,
      preferNvidia,
      abortSignal,
      onTrace: adaptTrace(onTrace),
    });
    while (true) {
      const step = await iterator.next();
      if (step.done) {
        assertComplete(step.value?.finishReason);
        break;
      }
      yield step.value;
    }
  } catch (error) {
    if (abortSignal?.aborted) throw error;
    throw translateError(error);
  }
}

/** Non-streaming single completion through the provider router. */
export async function generateTutorChat({
  messages,
  systemInstruction,
  effort = EFFORT_PROFILES.medium,
  effortLevel,
  complexity,
  requiresVision,
  preferNvidia,
  abortSignal,
}: StreamTutorParams): Promise<string> {
  const { routed, requiresVision: hasImages } = toRoutedMessages(messages);
  try {
    const result = await generateRoutedChat({
      messages: routed,
      systemInstruction,
      effort,
      effortLevel,
      complexity,
      requiresVision: requiresVision || hasImages,
      preferNvidia,
      abortSignal,
    });
    assertComplete(result.finishReason);
    if (!result.text.trim()) throw new TutorIncompleteError(result.finishReason ?? "empty");
    return result.text;
  } catch (error) {
    if (abortSignal?.aborted) throw error;
    throw translateError(error);
  }
}
