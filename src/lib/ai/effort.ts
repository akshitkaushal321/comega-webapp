/**
 * Reasoning effort profiles shared by the composer UI and the Tutor API.
 *
 * Low     → short answer, minimal retrieved context, fewer tokens.
 * Medium  → balanced answer with the normal study-material context.
 * High    → deepest reasoning, maximum context in view, largest answer budget.
 */
export type ReasoningEffort = "low" | "medium" | "high";

export interface EffortProfile {
  maxTokens: number;
  temperature: number;
  /** Cap on characters of subject documents injected into the prompt (RAG depth). */
  documentCharBudget: number;
  /** Cap on characters of prior conversation carried into the prompt. */
  historyCharBudget: number;
  /** Deterministic NLP processing policy for this mode. */
  analysis: {
    depth: "basic" | "balanced" | "deep";
    maxSecondaryIntents: number;
    contextTurns: number;
    entityLimit: number;
    queryExpansion: number;
  };
  /** How strictly visual candidates are evaluated in this mode. */
  visualRelevance: "basic" | "balanced" | "deep";
  /** Guidance appended to the system instruction. */
  promptGuidance: string;
}

export const EFFORT_PROFILES: Record<ReasoningEffort, EffortProfile> = {
  low: {
    maxTokens: 768,
    temperature: 0.35,
    documentCharBudget: 6_000,
    historyCharBudget: 3_000,
    analysis: {
      depth: "basic",
      maxSecondaryIntents: 0,
      contextTurns: 1,
      entityLimit: 4,
      queryExpansion: 1,
    },
    visualRelevance: "basic",
    promptGuidance:
      "REASONING EFFORT: LOW. Give a brief, direct answer in 2–4 short paragraphs. Use only the most obvious supporting detail from the provided notes, skip extended examples, caveats, and step-by-step derivations. Do not generate study resources unless explicitly asked.",
  },
  medium: {
    maxTokens: 2048,
    temperature: 0.6,
    documentCharBudget: 16_000,
    historyCharBudget: 8_000,
    analysis: {
      depth: "balanced",
      maxSecondaryIntents: 1,
      contextTurns: 3,
      entityLimit: 6,
      queryExpansion: 2,
    },
    visualRelevance: "balanced",
    promptGuidance:
      "REASONING EFFORT: MEDIUM. Give a clear, well-structured answer with the key explanation and a short example where useful. Ground it in the provided study materials. For a substantive study answer, ALWAYS finish with one ```resource fence holding a compact, self-contained Markdown mini-note so Comega can show the study-material card at the end.",
  },
  high: {
    maxTokens: 8192,
    temperature: 0.75,
    documentCharBudget: 24_000,
    historyCharBudget: 12_000,
    analysis: {
      depth: "deep",
      maxSecondaryIntents: 3,
      contextTurns: 5,
      entityLimit: 8,
      queryExpansion: 3,
    },
    visualRelevance: "deep",
    promptGuidance:
      "REASONING EFFORT: HIGH. Operate as a rigorous academic tutor: state assumptions, reason step by step, and derive the conclusion from the student's notes instead of jumping to an answer. Give a thorough, well-structured response: the core idea first, a complete derivation or argument, at least one worked example, relevant edge cases and common exam traps, and explicit links to the specific material provided. Compare alternative approaches and explain trade-offs where they matter. Use precise subject terminology and define it on first use. Cross-check your own reasoning and flag uncertainty rather than inventing details. Prefer depth over brevity, use the full answer budget when the question warrants it, but stay strictly on the question asked. ALWAYS finish a substantive study answer with one ```resource fence holding a comprehensive, self-contained Markdown mini-note (key concepts, formulas or steps, a worked example, pitfalls, and a short summary) so Comega can show the study-material card at the end.",
  },
};

export function resolveEffort(value: unknown): ReasoningEffort {
  return value === "low" || value === "high" ? value : "medium";
}
