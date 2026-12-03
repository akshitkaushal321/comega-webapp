/**
 * Decides whether a turn should use compact, casual-chat formatting.
 *
 * A study question can be phrased casually ("okk yaar yeh machine learning kya
 * hota hai?"). The NLP `requestKind` is left untouched for RAG activation; this
 * helper only protects answer structure, so such a turn still gets headings,
 * bullets and citations instead of one dense paragraph.
 */

export type TurnIntent =
  | "definition"
  | "comparison"
  | "procedure"
  | "exam_prep"
  | "current_info"
  | "calculation"
  | "causal"
  | "general";

/** Intents that always deserve a structured study answer. `current_info` is
 * intentionally excluded: a conversation-classified turn like "I feel tired
 * today" often lands there and must stay casual. */
const STUDY_INTENTS = new Set<TurnIntent>([
  "definition",
  "comparison",
  "procedure",
  "exam_prep",
  "calculation",
  "causal",
]);

export function isCasualConversation(analysis: {
  requestKind?: "conversation" | "research";
  intent?: TurnIntent;
}): boolean {
  if (analysis.requestKind !== "conversation") return false;
  return !STUDY_INTENTS.has(analysis.intent ?? "general");
}
