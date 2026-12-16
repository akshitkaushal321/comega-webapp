/**
 * Provider-aware LLM routing for Comega.
 *
 * Three external services are used:
 *  - Groq   `openai/gpt-oss-120b`  → normal chat, tutoring, reasoning, coding.
 *  - NVIDIA `nvidia/nemotron-3.5-super-vl-120b-a12b` → vision, document
 *    understanding (text extracted upstream) and advanced/complex reasoning.
 *  - OpenRouter `z-ai/glm-5.3:free` → last-resort reasoning fallback only.
 *  - Exa (see `exa.ts`) → semantic web search and deep research.
 *
 * Routing rules are deliberately conservative and capability-checked:
 *  - Groq is the default and the fallback for normal text.
 *  - NVIDIA is primary for high-effort/complex requests and mandatory for
 *    images because Groq's GPT-OSS endpoint rejects multimodal content.
 *  - OpenRouter GLM-5.3 is appended as the FINAL fallback (after Groq and
 *    NVIDIA) when configured; it is never a primary route.
 *  - Fallback only happens before the first token is yielded, so a partial
 *    answer is never regenerated or duplicated.
 *
 * All calls are plain `fetch` against OpenAI-compatible endpoints. No API key
 * ever appears in a trace, log line or thrown message.
 */

import type { ReasoningEffort } from "./effort.ts";

export type AiProviderId = "groq" | "nvidia" | "openrouter";

export interface ProviderCapabilities {
  text: boolean;
  streaming: boolean;
  tools: boolean;
  structuredOutput: boolean;
  vision: boolean;
  /** Raw PDF/video upload. False: documents are extracted to text upstream. */
  documents: boolean;
}

export interface ProviderConfig {
  id: AiProviderId;
  label: string;
  baseUrl: string;
  model: string;
  capabilities: ProviderCapabilities;
}

export interface ProviderImage {
  mimeType: string;
  base64: string;
  name?: string;
}

export interface RoutedMessage {
  role: "user" | "assistant" | "system";
  content: string;
  images?: ProviderImage[];
}

export interface OpenAiTool {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
  };
}

export type ProviderRoutingReason =
  | "vision_required"
  | "complex_reasoning"
  | "high_effort"
  | "normal_text";

export interface ProviderRouteHints {
  effort?: ReasoningEffort;
  complexity?: "simple" | "moderate" | "complex";
  requestKind?: "research" | "conversation";
  /** At least one image is attached to the request. */
  requiresVision?: boolean;
  /** Caller prefers NVIDIA (e.g. extracted PDF content). */
  preferNvidia?: boolean;
  /** Caller needs tool calls. Both configured models support them. */
  requiresTools?: boolean;
}

export interface ProviderRoute {
  primary: AiProviderId;
  fallback: AiProviderId[];
  reason: ProviderRoutingReason;
  requiresVision: boolean;
}

export interface ProviderTraceEvent {
  phase:
    | "route"
    | "attempt_start"
    | "attempt_failed"
    | "connection_open"
    | "first_chunk"
    | "complete";
  provider?: AiProviderId;
  model?: string;
  elapsedMs: number;
  status?: number;
  reason?: string;
  error?: string;
}

export class AiProviderError extends Error {
  readonly provider: AiProviderId;
  readonly model: string;
  readonly status?: number;
  readonly retryAfterSeconds?: number | null;
  readonly retryable: boolean;
  readonly partialDelivery: boolean;

  constructor(
    provider: AiProviderId,
    model: string,
    message: string,
    options: {
      status?: number;
      retryAfterSeconds?: number | null;
      retryable?: boolean;
      partialDelivery?: boolean;
    } = {}
  ) {
    // Provider messages can include account ids/quota JSON. Keep only a short
    // diagnostic and let the UI translate it into a friendly message.
    super(message.slice(0, 300));
    this.name = "AiProviderError";
    this.provider = provider;
    this.model = model;
    this.status = options.status;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    this.retryable = options.retryable ?? false;
    this.partialDelivery = options.partialDelivery ?? false;
  }
}

/**
 * Capabilities were verified live against the provider APIs on 2026-12-12:
 * - Groq GPT-OSS 120B: text 200, tool_calls 200, image content 400
 *   ("messages[0].content must be a string").
 * - NVIDIA Nemotron 3.5 Super VL: text 200, tool_calls 200, image_url 200.
 *   Raw PDF `image_url`/`file`/`input_file` parts returned 422, so documents
 *   are extracted to text before reaching the model.
 * - OpenRouter GLM-5.3 (free endpoint, verified via OpenRouter's
 *   `/models/{id}/endpoints`): supported_parameters include tools,
 *   tool_choice, response_format and structured_outputs; input modalities
 *   are text only, so vision/documents stay false.
 */
export const PROVIDER_CAPABILITIES: Record<AiProviderId, ProviderCapabilities> = {
  groq: {
    text: true,
    streaming: true,
    tools: true,
    structuredOutput: true,
    vision: false,
    documents: false,
  },
  nvidia: {
    text: true,
    streaming: true,
    tools: true,
    structuredOutput: true,
    vision: true,
    documents: false,
  },
  openrouter: {
    text: true,
    streaming: true,
    tools: true,
    structuredOutput: true,
    vision: false,
    documents: false,
  },
};

const DEFAULT_GROQ_BASE_URL = "https://api.groq.com/openai/v1";
const DEFAULT_NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";
const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const DEFAULT_NVIDIA_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const DEFAULT_OPENROUTER_MODEL = "z-ai/glm-5.3:free";

export function providerConfigs(): Record<AiProviderId, ProviderConfig> {
  return {
    groq: {
      id: "groq",
      label: "Groq",
      baseUrl: (process.env.GROQ_BASE_URL || DEFAULT_GROQ_BASE_URL).replace(/\/+$/, ""),
      model: process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL,
      capabilities: PROVIDER_CAPABILITIES.groq,
    },
    nvidia: {
      id: "nvidia",
      label: "NVIDIA",
      baseUrl: (process.env.NVIDIA_BASE_URL || DEFAULT_NVIDIA_BASE_URL).replace(/\/+$/, ""),
      model: process.env.NVIDIA_MODEL || DEFAULT_NVIDIA_MODEL,
      capabilities: PROVIDER_CAPABILITIES.nvidia,
    },
    openrouter: {
      id: "openrouter",
      label: "OpenRouter",
      baseUrl: (process.env.OPENROUTER_BASE_URL || DEFAULT_OPENROUTER_BASE_URL).replace(/\/+$/, ""),
      model: process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL,
      capabilities: PROVIDER_CAPABILITIES.openrouter,
    },
  };
}

/** Primary key first, then numbered fallbacks (`<NAME>_2` … `<NAME>_5`). */
function envApiKeys(baseName: string): string[] {
  return [
    process.env[baseName],
    ...Array.from({ length: 4 }, (_, index) => process.env[`${baseName}_${index + 2}`]),
  ].filter((key): key is string => Boolean(key?.trim()));
}

export function providerApiKeys(provider: AiProviderId): string[] {
  const baseName =
    provider === "groq" ? "GROQ_API_KEY" : provider === "nvidia" ? "NVIDIA_API_KEY" : "OPENROUTER_API_KEY";
  return envApiKeys(baseName);
}

export function isProviderConfigured(provider: AiProviderId): boolean {
  return providerApiKeys(provider).length > 0;
}

/** True when at least one text provider can answer. */
export function isAnyProviderConfigured(): boolean {
  return isProviderConfigured("groq") || isProviderConfigured("nvidia") || isProviderConfigured("openrouter");
}

/**
 * Deterministic route selection. The fallback list never includes a provider
 * that lacks a capability the request requires.
 */
export function selectProviderRoute(hints: ProviderRouteHints = {}): ProviderRoute {
  const requiresVision = Boolean(hints.requiresVision);
  const complex = hints.complexity === "complex";
  const highEffort = hints.effort === "high";

  if (requiresVision) {
    return {
      primary: "nvidia",
      fallback: [],
      reason: "vision_required",
      requiresVision,
    };
  }

  // OpenRouter (GLM-5.3) is appended LAST in every fallback chain: existing
  // primary/fallback behavior is unchanged, and GLM is only attempted after
  // Groq and NVIDIA have both failed before the first token.
  const reasoningFallback: AiProviderId[] = [];
  if (isProviderConfigured("groq")) reasoningFallback.push("groq");
  if (isProviderConfigured("openrouter")) reasoningFallback.push("openrouter");

  if (complex) {
    return {
      primary: "nvidia",
      fallback: reasoningFallback,
      reason: "complex_reasoning",
      requiresVision,
    };
  }

  if (highEffort || hints.preferNvidia) {
    return {
      primary: "nvidia",
      fallback: reasoningFallback,
      reason: highEffort ? "high_effort" : "complex_reasoning",
      requiresVision,
    };
  }

  const normalFallback: AiProviderId[] = [];
  if (isProviderConfigured("nvidia")) normalFallback.push("nvidia");
  if (isProviderConfigured("openrouter")) normalFallback.push("openrouter");

  return {
    primary: "groq",
    fallback: normalFallback,
    reason: "normal_text",
    requiresVision,
  };
}

function providerSupports(provider: AiProviderId, hints: ProviderRouteHints): boolean {
  const capabilities = PROVIDER_CAPABILITIES[provider];
  if (hints.requiresVision && !capabilities.vision) return false;
  if (hints.requiresTools && !capabilities.tools) return false;
  return capabilities.text;
}

export function routePlannedProviders(hints: ProviderRouteHints = {}): Array<{ provider: AiProviderId; reason: ProviderRoutingReason }> {
  const route = selectProviderRoute(hints);
  const planned: Array<{ provider: AiProviderId; reason: ProviderRoutingReason }> = [];
  for (const provider of [route.primary, ...route.fallback]) {
    if (!providerSupports(provider, hints)) continue;
    if (!isProviderConfigured(provider)) continue;
    if (planned.some((entry) => entry.provider === provider)) continue;
    planned.push({ provider, reason: route.reason });
  }
  return planned;
}

export interface ProviderChatParams {
  messages: RoutedMessage[];
  systemInstruction?: string;
  effort: { temperature: number; maxTokens: number };
  effortLevel?: ReasoningEffort;
  complexity?: ProviderRouteHints["complexity"];
  requestKind?: ProviderRouteHints["requestKind"];
  requiresVision?: boolean;
  preferNvidia?: boolean;
  tools?: OpenAiTool[];
  toolChoice?: "auto" | "none" | "required";
  responseFormat?: { type: "json_object" | "text" } | { type: "json_schema"; json_schema: Record<string, unknown> };
  abortSignal?: AbortSignal;
  onTrace?: (event: ProviderTraceEvent) => void;
  /** Test seam. Never set from request input. */
  fetchImpl?: typeof fetch;
  /** Test seam. Defaults to the process environment. */
  providerKeys?: Partial<Record<AiProviderId, string[]>>;
  /** Maximum wall-clock time to establish a connection. */
  connectTimeoutMs?: number;
}

export interface RoutedFinish {
  finishReason: string | null;
  provider: AiProviderId;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  toolCalls?: Array<{ id: string; name: string; arguments: string }>;
}

export interface RoutedGeneration extends RoutedFinish {
  text: string;
}

type OpenAiContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

interface OpenAiChatMessage {
  role: "system" | "user" | "assistant";
  content: string | OpenAiContentPart[];
}

export function toOpenAiMessages(
  messages: RoutedMessage[],
  systemInstruction?: string
): OpenAiChatMessage[] {
  const result: OpenAiChatMessage[] = [];
  if (systemInstruction?.trim()) {
    result.push({ role: "system", content: systemInstruction.trim() });
  }
  for (const message of messages) {
    if (message.role === "system") continue;
    const text = message.content?.trim();
    const images = message.images ?? [];
    if (!text && images.length === 0) continue;
    if (images.length === 0) {
      result.push({ role: message.role, content: text });
      continue;
    }
    const parts: OpenAiContentPart[] = [];
    if (text) parts.push({ type: "text", text });
    for (const image of images) {
      parts.push({
        type: "image_url",
        image_url: { url: `data:${image.mimeType};base64,${image.base64}` },
      });
    }
    result.push({ role: message.role, content: parts });
  }
  return result;
}

function trace(params: ProviderChatParams, event: ProviderTraceEvent): void {
  try {
    params.onTrace?.(event);
  } catch {
    // Instrumentation must never affect generation.
  }
}

function retryAfterFrom(response: Response, message: string): number | null {
  const header = response.headers.get("retry-after");
  if (header && Number.isFinite(Number(header))) return Math.ceil(Number(header));
  const match = message.match(/(?:try again|retry) in (?:(\d+)m)?\s*([\d.]+)s/i);
  if (!match) return null;
  const minutes = Number(match[1] || 0);
  const seconds = Number(match[2] || 0);
  return Math.ceil(minutes * 60 + seconds);
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

function errorMessageFromBody(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === "string") return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    // fall through
  }
  return body.replace(/\s+/g, " ").trim() || `Provider returned HTTP ${status}`;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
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

interface AttemptKeys {
  provider: AiProviderId;
  config: ProviderConfig;
  keys: string[];
}

function buildAttempts(params: ProviderChatParams): AttemptKeys[] {
  const configs = providerConfigs();
  const planned = routePlannedProviders({
    effort: params.effortLevel,
    complexity: params.complexity,
    requestKind: params.requestKind,
    requiresVision: params.requiresVision,
    preferNvidia: params.preferNvidia,
    requiresTools: Boolean(params.tools?.length),
  });
  return planned.map(({ provider }) => ({
    provider,
    config: configs[provider],
    keys: params.providerKeys?.[provider] ?? providerApiKeys(provider),
  }));
}

function buildRequestBody(params: ProviderChatParams, provider: AiProviderId, model: string, stream: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages: toOpenAiMessages(params.messages, params.systemInstruction),
    temperature: params.effort.temperature,
    max_tokens: params.effort.maxTokens,
    stream,
  };
  if (provider === "groq" && params.effortLevel === "low") {
    // Low-effort turns (incl. the greeting/simple fast path) should not spend
    // seconds on hidden reasoning before the first visible token.
    body.reasoning_effort = "low";
  }
  if (provider === "nvidia") {
    // Verified live (2026-12-13): without this, Nemotron VL streams a long
    // silent reasoning_content preamble (8-30s+) before the first content
    // token, which delays time-to-first-token. Disabling hidden thinking
    // cuts first content to <0.3s on probe prompts. Case/mode routing and
    // research sources are unchanged.
    body.chat_template_kwargs = { enable_thinking: false };
  }
  if (stream) body.stream_options = { include_usage: true };
  if (params.tools?.length) {
    body.tools = params.tools;
    body.tool_choice = params.toolChoice ?? "auto";
  }
  if (params.responseFormat) body.response_format = params.responseFormat;
  return body;
}

async function openStream(
  params: ProviderChatParams,
  attempt: AttemptKeys,
  key: string,
  fetchImpl: typeof fetch
): Promise<{ response: Response; controller: AbortController; startedAt: number; release: () => void }> {
  const controller = new AbortController();
  const signal = params.abortSignal;
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });

  const timeoutMs = params.connectTimeoutMs ?? 45_000;
  const timer = setTimeout(
    () => controller.abort(new AiProviderError(attempt.provider, attempt.config.model, "Provider connection timed out", { retryable: true })),
    timeoutMs
  );

  const release = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abortFromCaller);
  };

  const startedAt = performance.now();
  try {
    const response = await fetchImpl(`${attempt.config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(buildRequestBody(params, attempt.provider, attempt.config.model, true)),
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    return { response, controller, startedAt, release };
  } catch (error) {
    release();
    controller.abort();
    throw error;
  }
}

interface ParsedSseChunk {
  text: string;
  finishReason: string | null;
  usage?: { input?: number; output?: number };
  toolCalls?: Array<{ index: number; id?: string; name?: string; arguments?: string }>;
}

function parseSseData(payload: string): ParsedSseChunk | null {
  try {
    const json = JSON.parse(payload) as {
      choices?: Array<{
        delta?: {
          content?: string | null;
          tool_calls?: Array<{
            index?: number;
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
        finish_reason?: string | null;
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = json.choices?.[0];
    return {
      text: choice?.delta?.content ?? "",
      finishReason: choice?.finish_reason ?? null,
      usage: json.usage
        ? { input: json.usage.prompt_tokens, output: json.usage.completion_tokens }
        : undefined,
      toolCalls: choice?.delta?.tool_calls?.map((call, index) => ({
        index: call.index ?? index,
        id: call.id,
        name: call.function?.name,
        arguments: call.function?.arguments,
      })),
    };
  } catch {
    return null;
  }
}

async function* readSse(
  response: Response,
  provider: AiProviderId,
  model: string
): AsyncGenerator<{ text: string; finishReason: string | null; usage?: { input?: number; output?: number }; toolCallDelta?: Array<{ index: number; id?: string; name?: string; arguments?: string }> }> {
  if (!response.body) {
    throw new AiProviderError(provider, model, "Provider returned an empty stream");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      for (const event of events) {
        for (const line of event.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          if (payload === "[DONE]") {
            finished = true;
            break;
          }
          const parsed = parseSseData(payload);
          if (!parsed) continue;
          if (parsed.finishReason) finished = true;
          yield {
            text: parsed.text,
            finishReason: parsed.finishReason,
            usage: parsed.usage,
            toolCallDelta: parsed.toolCalls,
          };
        }
        if (finished) break;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // stream already closed
    }
  }
}

function mergeToolCalls(
  accumulator: Map<number, { id: string; name: string; arguments: string }>,
  deltas?: Array<{ index: number; id?: string; name?: string; arguments?: string }>
) {
  for (const delta of deltas ?? []) {
    const current = accumulator.get(delta.index) ?? { id: "", name: "", arguments: "" };
    if (delta.id) current.id = delta.id;
    if (delta.name) current.name += delta.name;
    if (delta.arguments) current.arguments += delta.arguments;
    accumulator.set(delta.index, current);
  }
}

/**
 * Stream a routed completion.
 *
 * Fallback is only attempted before the first token is yielded. After that,
 * the error is surfaced with `partialDelivery: true` so the caller never
 * duplicates half an answer.
 */
export async function* streamRoutedChat(
  params: ProviderChatParams
): AsyncGenerator<string, RoutedFinish> {
  const startedAt = performance.now();
  const attempts = buildAttempts(params);
  if (!attempts.length) {
    if (params.requiresVision) {
      throw new AiProviderError("nvidia", providerConfigs().nvidia.model, "NVIDIA_API_KEY is not configured for image analysis");
    }
    throw new AiProviderError("groq", providerConfigs().groq.model, "No AI provider is configured");
  }

  const route = selectProviderRoute({
    effort: params.effortLevel,
    complexity: params.complexity,
    requiresVision: params.requiresVision,
    preferNvidia: params.preferNvidia,
  });
  trace(params, {
    phase: "route",
    provider: route.primary,
    elapsedMs: Math.round(performance.now() - startedAt),
    reason: route.reason,
  });

  let lastError: unknown = null;

  for (const attempt of attempts) {
    for (const key of attempt.keys) {
      let sawFirstToken = false;
      let response: Response | null = null;
      let controller: AbortController | null = null;
      let release: (() => void) | null = null;
      let attemptStartedAt = performance.now();

      for (let retry = 0; retry < 2; retry++) {
        try {
          trace(params, {
            phase: "attempt_start",
            provider: attempt.provider,
            model: attempt.config.model,
            elapsedMs: Math.round(performance.now() - startedAt),
          });
          const opened = await openStream(params, attempt, key, params.fetchImpl ?? fetch);
          response = opened.response;
          controller = opened.controller;
          release = opened.release;
          attemptStartedAt = opened.startedAt;
          if (!response.ok) {
            const body = await response.text().catch(() => "");
            const message = errorMessageFromBody(response.status, body);
            const error = new AiProviderError(attempt.provider, attempt.config.model, message, {
              status: response.status,
              retryAfterSeconds: retryAfterFrom(response, message),
              retryable: isRetryableStatus(response.status),
            });
            trace(params, {
              phase: "attempt_failed",
              provider: attempt.provider,
              model: attempt.config.model,
              elapsedMs: Math.round(performance.now() - startedAt),
              status: response.status,
              error: message.slice(0, 160),
            });
            release();
            release = null;
            controller.abort();
            controller = null;
            response = null;
            if (retry === 0 && error.retryable) {
              await wait(Math.min((error.retryAfterSeconds ?? 1) * 1000, 3000), params.abortSignal);
              continue;
            }
            lastError = error;
            break;
          }

          trace(params, {
            phase: "connection_open",
            provider: attempt.provider,
            model: attempt.config.model,
            elapsedMs: Math.round(performance.now() - startedAt),
            status: response.status,
          });

          let finishReason: string | null = null;
          let usage: { input?: number; output?: number } | undefined;
          const toolCalls = new Map<number, { id: string; name: string; arguments: string }>();

          try {
            for await (const chunk of readSse(response, attempt.provider, attempt.config.model)) {
              if (params.abortSignal?.aborted) {
                throw new AiProviderError(attempt.provider, attempt.config.model, "Request aborted", {
                  retryable: false,
                  partialDelivery: sawFirstToken,
                });
              }
              if (chunk.usage) usage = chunk.usage;
              mergeToolCalls(toolCalls, chunk.toolCallDelta);
              if (chunk.text) {
                if (!sawFirstToken) {
                  sawFirstToken = true;
                  trace(params, {
                    phase: "first_chunk",
                    provider: attempt.provider,
                    model: attempt.config.model,
                    elapsedMs: Math.round(performance.now() - attemptStartedAt),
                  });
                }
                yield chunk.text;
              }
              if (chunk.finishReason) finishReason = chunk.finishReason;
            }
          } finally {
            release();
            release = null;
            controller.abort();
            controller = null;
            response = null;
          }

          trace(params, {
            phase: "complete",
            provider: attempt.provider,
            model: attempt.config.model,
            elapsedMs: Math.round(performance.now() - startedAt),
            reason: finishReason ?? undefined,
          });
          return {
            finishReason,
            provider: attempt.provider,
            model: attempt.config.model,
            inputTokens: usage?.input,
            outputTokens: usage?.output,
            toolCalls: toolCalls.size ? [...toolCalls.values()] : undefined,
          };
        } catch (error) {
          if (error instanceof AiProviderError && error.partialDelivery) throw error;
          if (params.abortSignal?.aborted) {
            throw error instanceof AiProviderError
              ? error
              : new AiProviderError(attempt.provider, attempt.config.model, "Request aborted", {
                  retryable: false,
                  partialDelivery: sawFirstToken,
                });
          }
          release?.();
          release = null;
          controller?.abort();
          controller = null;
          response = null;
          lastError = error;
          const retryable =
            error instanceof AiProviderError ? error.retryable : /timeout|timed out|fetch failed|ECONN|socket|network/i.test(error instanceof Error ? error.message : String(error));
          trace(params, {
            phase: "attempt_failed",
            provider: attempt.provider,
            model: attempt.config.model,
            elapsedMs: Math.round(performance.now() - startedAt),
            error: error instanceof Error ? error.message.slice(0, 160) : "unknown provider error",
          });
          if (sawFirstToken) {
            throw error instanceof AiProviderError
              ? error
              : new AiProviderError(attempt.provider, attempt.config.model, error instanceof Error ? error.message : "Provider stream failed", {
                  retryable: false,
                  partialDelivery: true,
                });
          }
          if (retry === 0 && retryable) {
            await wait(1000, params.abortSignal);
            continue;
          }
          break;
        }
      }
      // This key is exhausted (or rejected retryably); try the next key before
      // moving to the fallback provider.
    }
  }

  if (lastError instanceof AiProviderError) throw lastError;
  throw new AiProviderError(
    attempts[0]?.provider ?? "groq",
    attempts[0]?.config.model ?? providerConfigs().groq.model,
    lastError instanceof Error ? lastError.message : "Every AI provider is unavailable right now."
  );
}

/** Non-streaming variant used by structured generators (cards, quizzes, notes). */
export async function generateRoutedChat(params: ProviderChatParams): Promise<RoutedGeneration> {
  const startedAt = performance.now();
  const attempts = buildAttempts(params);
  if (!attempts.length) {
    if (params.requiresVision) {
      throw new AiProviderError("nvidia", providerConfigs().nvidia.model, "NVIDIA_API_KEY is not configured for image analysis");
    }
    throw new AiProviderError("groq", providerConfigs().groq.model, "No AI provider is configured");
  }

  let lastError: unknown = null;
  for (const attempt of attempts) {
    for (const key of attempt.keys) {
      for (let retry = 0; retry < 2; retry++) {
        try {
          trace(params, {
            phase: "attempt_start",
            provider: attempt.provider,
            model: attempt.config.model,
            elapsedMs: Math.round(performance.now() - startedAt),
          });
          const controller = new AbortController();
          const abortFromCaller = () => controller.abort(params.abortSignal?.reason);
          if (params.abortSignal?.aborted) abortFromCaller();
          else params.abortSignal?.addEventListener("abort", abortFromCaller, { once: true });
          const timer = setTimeout(
            () => controller.abort(new Error("Provider request timed out")),
            params.connectTimeoutMs ?? 90_000
          );

          let response: Response;
          try {
            response = await (params.fetchImpl ?? fetch)(`${attempt.config.baseUrl}/chat/completions`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${key}`,
              },
              body: JSON.stringify(buildRequestBody(params, attempt.provider, attempt.config.model, false)),
              signal: controller.signal,
              cache: "no-store",
            });
          } finally {
            clearTimeout(timer);
            params.abortSignal?.removeEventListener("abort", abortFromCaller);
          }

          if (!response.ok) {
            const body = await response.text().catch(() => "");
            const message = errorMessageFromBody(response.status, body);
            const error = new AiProviderError(attempt.provider, attempt.config.model, message, {
              status: response.status,
              retryAfterSeconds: retryAfterFrom(response, message),
              retryable: isRetryableStatus(response.status),
            });
            trace(params, {
              phase: "attempt_failed",
              provider: attempt.provider,
              model: attempt.config.model,
              elapsedMs: Math.round(performance.now() - startedAt),
              status: response.status,
              error: message.slice(0, 160),
            });
            lastError = error;
            if (retry === 0 && error.retryable) {
              await wait(Math.min((error.retryAfterSeconds ?? 1) * 1000, 3000), params.abortSignal);
              continue;
            }
            break;
          }

          const json = (await response.json()) as {
            choices?: Array<{
              finish_reason?: string | null;
              message?: {
                content?: string | null;
                tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
              };
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const choice = json.choices?.[0];
          const text = choice?.message?.content ?? "";
          const toolCalls = choice?.message?.tool_calls
            ?.map((call) => ({
              id: call.id ?? "",
              name: call.function?.name ?? "",
              arguments: call.function?.arguments ?? "",
            }))
            .filter((call) => call.name);
          trace(params, {
            phase: "complete",
            provider: attempt.provider,
            model: attempt.config.model,
            elapsedMs: Math.round(performance.now() - startedAt),
            reason: choice?.finish_reason ?? undefined,
          });
          return {
            text,
            finishReason: choice?.finish_reason ?? null,
            provider: attempt.provider,
            model: attempt.config.model,
            inputTokens: json.usage?.prompt_tokens,
            outputTokens: json.usage?.completion_tokens,
            toolCalls: toolCalls?.length ? toolCalls : undefined,
          };
        } catch (error) {
          lastError = error;
          const retryable =
            error instanceof AiProviderError
              ? error.retryable
              : /timeout|timed out|fetch failed|ECONN|socket|network/i.test(error instanceof Error ? error.message : String(error));
          trace(params, {
            phase: "attempt_failed",
            provider: attempt.provider,
            model: attempt.config.model,
            elapsedMs: Math.round(performance.now() - startedAt),
            error: error instanceof Error ? error.message.slice(0, 160) : "unknown provider error",
          });
          if (params.abortSignal?.aborted) throw error;
          if (retry === 0 && retryable) {
            await wait(1000, params.abortSignal);
            continue;
          }
          break;
        }
      }
    }
  }

  if (lastError instanceof AiProviderError) throw lastError;
  throw new AiProviderError(
    attempts[0]?.provider ?? "groq",
    attempts[0]?.config.model ?? providerConfigs().groq.model,
    lastError instanceof Error ? lastError.message : "Every AI provider is unavailable right now."
  );
}

/** Human-readable, secret-free provider status for diagnostics. */
export function providerStatus(): Array<{ provider: AiProviderId; model: string; configured: boolean; capabilities: ProviderCapabilities }> {
  const configs = providerConfigs();
  return (["groq", "nvidia", "openrouter"] as const).map((provider) => ({
    provider,
    model: configs[provider].model,
    configured: isProviderConfigured(provider),
    capabilities: configs[provider].capabilities,
  }));
}
