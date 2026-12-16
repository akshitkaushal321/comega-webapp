/**
 * SISM Provider Gateway
 *
 * The only layer allowed to call a model provider from the SISM pipeline.
 * Delegates to the shared provider router, which implements the
 * Groq/NVIDIA architecture:
 *  - Normal text → Groq `openai/gpt-oss-120b`, NVIDIA fallback on failure.
 *  - Complex or high-effort reasoning → NVIDIA Nemotron, Groq fallback.
 *  - Images → NVIDIA Nemotron VL (Groq GPT-OSS has no vision).
 *  - OpenRouter GLM-5.3 → final fallback only, after Groq/NVIDIA fail.
 * Fallback only happens before the first token, so a partial answer is
 * never regenerated. No prompt construction happens here.
 */

import { EFFORT_PROFILES } from "../ai/effort.ts";
import { streamRoutedChat, type RoutedMessage } from "../ai/provider-router.ts";
import type { ProviderGateway, SISMProviderFinish } from "../../types/sism.ts";

/**
 * @deprecated Provider-level routing replaced model-list ordering. Kept so
 * existing imports keep working; values are the configured primary models.
 */
export const CHEAP_FIRST_MODELS = [
  process.env.GROQ_MODEL || "openai/gpt-oss-120b",
  process.env.NVIDIA_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b",
] as const;

export function createProviderGateway(): ProviderGateway {
  return {
    async *stream({ messages, systemInstruction, effort, complexity, images, abortSignal }) {
      const profile = EFFORT_PROFILES[effort];
      const routed: RoutedMessage[] = messages.map(({ role, content }) => ({ role, content }));
      if (images?.length && routed.length) {
        const lastUser = [...routed].reverse().find((message) => message.role === "user") ?? routed[routed.length - 1];
        lastUser.images = images;
      }

      const iterator = streamRoutedChat({
        messages: routed,
        systemInstruction,
        effort: profile,
        effortLevel: effort,
        complexity,
        requiresVision: Boolean(images?.length),
        abortSignal,
        onTrace: (event) => {
          if (event.phase === "route" || event.phase === "attempt_failed" || event.phase === "complete") {
            console.info("[sism-gateway]", JSON.stringify({
              phase: event.phase,
              provider: event.provider,
              model: event.model,
              reason: event.reason,
              status: event.status,
            }));
          }
        },
      });

      let finish: SISMProviderFinish | undefined;
      while (true) {
        const step = await iterator.next();
        if (step.done) {
          finish = step.value;
          break;
        }
        yield step.value;
      }
      return {
        finishReason: finish?.finishReason ?? "stop",
        model: finish?.model ?? "",
        inputTokens: finish?.inputTokens,
        outputTokens: finish?.outputTokens,
      } satisfies SISMProviderFinish;
    },
  };
}
