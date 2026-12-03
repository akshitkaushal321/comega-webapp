/**
 * SISM · System 5 — Response Architecture System
 *
 * Deterministic response planning. The LLM executes this plan; it never creates
 * one. No extra model call, no network call.
 */

import type { ReasoningEffort } from "../ai/effort";
import { EFFORT_PROFILES } from "../ai/effort.ts";
import { isCasualConversation } from "./conversation-mode.ts";
import { isVisuallyRelevant } from "./visual-relevance.ts";
import type {
  ResponseArchitectureSystem,
  SISMPlanSection,
  SISMResponsePlan,
} from "../../types/sism";

const SECTIONS_BY_INTENT: Record<string, SISMPlanSection[]> = {
  definition: ["direct_answer", "reasoning", "example", "summary"],
  comparison: ["direct_answer", "comparison", "mistakes", "summary"],
  procedure: ["direct_answer", "steps", "example", "summary"],
  exam_prep: ["direct_answer", "steps", "mistakes", "summary"],
  calculation: ["direct_answer", "formula", "example", "mistakes"],
  causal: ["direct_answer", "reasoning", "example", "summary"],
  current_info: ["direct_answer", "reasoning", "summary"],
  general: ["direct_answer", "reasoning", "summary"],
};

const DEPTH_BY_EFFORT: Record<ReasoningEffort, SISMResponsePlan["depth"]> = {
  low: "brief",
  medium: "balanced",
  high: "thorough",
};

const CODING_QUERY_PATTERN =
  /\b(code|program|function|script|algorithm|implement|debug|fix\s+(?:this|the)\s+(?:bug|error|code)|sql|query|python|javascript|typescript|c\+\+|java|rust|golang|recursion|linked\s+list|binary\s+tree)\b/i;

export function isCodingQuery(question: string): boolean {
  return CODING_QUERY_PATTERN.test(question);
}

export function createResponseArchitectureSystem(): ResponseArchitectureSystem {
  return {
    plan({ analysis, evidence, effort, imagePermission }) {
      // A casually phrased study question still deserves a study plan, not the
      // minimal chat shape.
      const conversational = isCasualConversation(analysis);
      const coding = !conversational && isCodingQuery(analysis.resolvedQuestion);
      const isDeepAnalysis =
        analysis.routeClass === "DEEP_COMPARATIVE_ANALYSIS" ||
        analysis.routeClass === "FACT_CHECK";
      const sections: SISMPlanSection[] =
        conversational
          ? ["direct_answer", "summary"]
          : isDeepAnalysis
            ? ["direct_answer", "comparison", "reasoning", "mistakes", "summary"]
            : coding && analysis.intent === "general"
              ? ["direct_answer", "example", "mistakes", "summary"]
              : SECTIONS_BY_INTENT[analysis.intent] || SECTIONS_BY_INTENT.general;

      void evidence; // Evidence affects prompt content, not deterministic structure.

      // Medium and High effort always show images on study/research questions.
      // Low effort keeps visual-relevance gating; conversation mode never auto-images.
      const wantsImages = imagePermission
        ? imagePermission.allowed
        : analysis.requestKind === "research"
          ? effort === "low"
            ? isVisuallyRelevant({
                question: analysis.resolvedQuestion,
                requestKind: analysis.requestKind,
                intent: analysis.intent,
              })
            : true
          : false;

      // Multi-step reasoning: when the deterministic complexity signal flags a
      // compound question, derive the sub-questions the final answer must cover.
      const subQuestions =
        analysis.complexity === "complex"
          ? [
              ...(analysis.secondaryIntents ?? []).map((intent) => `${analysis.resolvedQuestion} — ${intent}`),
              ...(analysis.queries ?? []).slice(1),
            ]
              .map((question) => question.trim())
              .filter(Boolean)
          : [];
      const uniqueSubQuestions = [...new Set(subQuestions)];

      return {
        sections: [...sections],
        formatFlags: {
          table: analysis.intent === "comparison" || analysis.routeClass === "DEEP_COMPARATIVE_ANALYSIS",
          chart: false,
          resource: false,
          math: analysis.intent === "calculation",
          images: wantsImages,
        },
        depth:
          analysis.responseDepth === "comprehensive"
            ? "thorough"
            : analysis.responseDepth === "structured"
              ? "balanced"
              : analysis.responseDepth === "brief"
                ? "brief"
                : DEPTH_BY_EFFORT[effort],
        maxOutputTokens: EFFORT_PROFILES[effort].maxTokens,
        ...(uniqueSubQuestions.length ? { subQuestions: uniqueSubQuestions } : {}),
      };
    },
  };
}
