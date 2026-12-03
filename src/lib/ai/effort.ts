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
      "REASONING EFFORT: LOW. Give a crisp, authoritative answer with a clear `##` headline and 2–3 concise paragraphs or bullet points. Cite retrieved sources inline with `[n]`. Skip extended derivations and do not generate study resources unless explicitly asked.",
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
      "REASONING EFFORT: MEDIUM. Structure the response cleanly with a `##` main header, focused `###` subheadings, scannable bullet points, and a concise example or Markdown table when helpful. Cite every research claim inline with `[n]` from the verified sources provided. For a substantive study answer, ALWAYS finish with one ```resource fence holding a compact, self-contained Markdown mini-note so Comega can show the study-material card at the end.",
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
      "REASONING EFFORT: HIGH. Deliver a master-level, authoritative breakdown with clear `##` section headers and `###` subheadings. Lead with the core insight, then provide deep step-by-step analysis, structured Markdown tables, Mermaid flowcharts (`mermaid`) or `chart` blocks when comparisons/flows/data clarify the topic, worked examples, trade-offs, and edge cases. Cite every research or factual claim inline with `[n]` from the retrieved primary/verified sources. Never invent details or print raw '[Unverified]' tags. ALWAYS finish a substantive study answer with one ```resource fence holding a comprehensive, self-contained Markdown mini-note (key concepts, formulas/steps, worked example, pitfalls, and summary) so Comega can show the study-material card at the end.",
  },
};

export function resolveEffort(value: unknown): ReasoningEffort {
  return value === "low" || value === "high" ? value : "medium";
}
