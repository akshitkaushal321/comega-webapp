/**
 * SISM · System 3 — NLP System
 *
 * Wraps the existing deterministic NLP helpers behind the SISM contract.
 * No LLM calls, no network calls, no behaviour change.
 */

import type {
  NLPSystem,
  SISMAnalysis,
  SISMHistoryEntry,
  SISMRequestKind,
  SISMScript,
} from "../../types/sism.ts";
import type { QueryAnalysis } from "../../types/research.ts";
import type { ReasoningEffort } from "../ai/effort.ts";
import { analyseQuestion, classifyRequestKind } from "../ai/nlp.ts";
import { decomposeQuery } from "./query-decomposer.ts";

function toScript(language: SISMAnalysis["language"], text: string): SISMScript {
  return language === "hi" || /\p{Script=Devanagari}/u.test(text) ? "devanagari" : "latin";
}

/** Confidence is a cheap heuristic; ambiguity is surfaced instead of guessed. */
function confidenceFor(analysis: QueryAnalysis): number {
  if (analysis.intent !== "general") return 0.82;
  if (analysis.keyphrases.length >= 2) return 0.7;
  if (analysis.isFollowUp) return 0.6;
  return 0.45;
}

export function createNLPSystem(): NLPSystem {
  return {
    analyse(
      query: string,
      recentTurns: string[],
      subjectTitle = "",
      recentHistory: SISMHistoryEntry[] = [],
      effort: ReasoningEffort = "medium",
      precomputed?: QueryAnalysis
    ): SISMAnalysis {
      const base = precomputed ?? analyseQuestion(query, subjectTitle, recentTurns, recentHistory, effort);
      const language = base.language;
      const confidence = confidenceFor(base);
      const requestKind: SISMRequestKind = classifyRequestKind(query, base);
      const ambiguity = confidence < 0.6 || Boolean(base.ambiguousFollowUp);
      const decomposition = decomposeQuery({
        question: base.resolvedQuestion || query,
        intent: base.intent,
        keyphrases: base.keyphrases,
        subjectTitle,
      });

      return {
        ...base,
        language,
        script: toScript(language, query),
        requestKind,
        ambiguity,
        confidence,
        routeClass: decomposition.routeClass,
        decomposedSubQueries: decomposition.subQueries,
        degraded: ambiguity ? "low_confidence_analysis" : undefined,
      };
    },
  };
}
