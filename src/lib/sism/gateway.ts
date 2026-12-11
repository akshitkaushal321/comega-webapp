/**
 * SISM Provider Gateway
 *
 * The only layer allowed to call a model provider. Cheapest-first ordering,
 * key rotation and 429/TPD handling stay in the existing Groq helper; Gemini
 * is used only as a fallback. No prompt construction happens here.
 */

import { EFFORT_PROFILES } from "@/lib/ai/effort";
import { streamTutorChat as streamGroq } from "@/lib/ai/groq";
import { streamTutorChat as streamGemini } from "@/lib/ai/gemini";
import type { ProviderGateway, SISMProviderFinish } from "@/types/sism";

/**
 * Ordered from cheapest/smaller to larger. Passed as an explicit modelOrder so
 * the existing helper's default order is unchanged for other callers.
 */
export const CHEAP_FIRST_MODELS = [
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
] as const;

export function createProviderGateway(): ProviderGateway {
  return {
    async *stream({ messages, systemInstruction, effort, abortSignal }) {
      const payload = messages.map(({ role, content }) => ({ role, content }));
      const profile = EFFORT_PROFILES[effort];
      let activeModel: string = CHEAP_FIRST_MODELS[0];
      let groqError: unknown = null;
      let yieldedAny = false;

      try {
        const iterator = streamGroq({
          messages: payload,
          systemInstruction,
          effort: profile,
          abortSignal,
          modelOrder: [...CHEAP_FIRST_MODELS],
          onTrace: (event) => {
            if (event.phase === "connection_open" || event.phase === "first_chunk") {
              activeModel = event.model;
              console.info("[sism-gateway]", JSON.stringify({ phase: event.phase, model: event.model }));
            }
          },
        });

        while (true) {
          const step = await iterator.next();
          if (step.done) break;
          yieldedAny = true;
          yield step.value;
        }
        return { finishReason: "stop", model: activeModel } satisfies SISMProviderFinish;
      } catch (error) {
        if (abortSignal?.aborted) throw error;
        // Never restart on a second provider after partial output: the caller
        // surfaces the partial text as an error instead of a doubled answer
        // (mirrors the legacy path's yielded-guard in the tutor route).
        if (yieldedAny) throw error;
        groqError = error;
        console.warn("[sism] Groq generation failed, trying Gemini fallback:", error);
      }

      if (!process.env.GEMINI_API_KEY) {
        throw groqError instanceof Error
          ? groqError
          : new Error("Every AI provider is unavailable right now. Please try again in a moment.");
      }

      let geminiModel = "gemini";
      const iterator = streamGemini({
        messages: payload,
        systemInstruction,
        effort: profile,
        abortSignal,
        onTrace: (event) => {
          if (event.model) {
            geminiModel = event.model;
            console.info("[sism-gateway]", JSON.stringify({ phase: "gemini", model: event.model }));
          }
        },
      });

      while (true) {
        const step = await iterator.next();
        if (step.done) break;
        yield step.value;
      }
      return { finishReason: "stop", model: geminiModel } satisfies SISMProviderFinish;
    },
  };
}
