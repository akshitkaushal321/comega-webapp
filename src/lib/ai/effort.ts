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
      "REASONING EFFORT: LOW. Give a direct, brief answer that is still scannable: one bold answer line, then 3–5 `-` bullets or numbered steps under a single `##` heading. Bold the key term in each point, cite retrieved sources inline with `[n]`, and skip derivations, tables and study resources unless the student asks.",
  },
  medium: {
    maxTokens: 4096,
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
      "REASONING EFFORT: MEDIUM. Structure the answer for scanning: a bold one-line answer, 2–4 `##` sections with focused `###` subheadings, and short 1–2 sentence lines. Turn every collection of points into a `-` bullet list or numbered steps, bold the key term in each point, use one example or Markdown table only when it adds clarity, and cite every research claim inline with `[n]`. Never return a dense paragraph. ALWAYS finish a substantive study answer with one ```resource fence holding a compact, self-contained Markdown mini-note so Comega can show the study-material card at the end.",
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
      "REASONING EFFORT: HIGH. Deliver a master-level but highly scannable breakdown: a bold core insight, then 3–6 `##` sections with `###` subheadings, short lines, and bullet points or numbered steps for every group of points. Use structured Markdown tables and Mermaid/`chart` blocks only when they genuinely clarify, put worked examples, trade-offs and edge cases under their own subheadings, and cite every factual claim inline with `[n]` from the retrieved primary/verified sources. Never invent details, print raw '[Unverified]' tags, or return a wall of text. ALWAYS finish a substantive study answer with one ```resource fence holding a comprehensive, self-contained Markdown mini-note (key concepts, formulas/steps, worked example, pitfalls, and summary) so Comega can show the study-material card at the end.",
  },
};

export function resolveEffort(value: unknown): ReasoningEffort {
  return value === "low" || value === "high" ? value : "medium";
}
