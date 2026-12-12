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

const STUDY_QUESTION_RE =
  /\b(explain|describe|define|compare|difference|why|how\s+(?:does|do|is|are|can)|what\s+(?:is|are|causes|happens)|steps?|formula|chart|graph|plot|samjh|kya\s+(?:hai|hota)|batao|elaborate|detail)\b/i;

export function isCasualConversation(analysis: {
  requestKind?: "conversation" | "research";
  intent?: TurnIntent;
  /** Current/resolved question text, harmless to pass from any caller. */
  message?: string;
  resolvedQuestion?: string;
}): boolean {
  if (analysis.requestKind !== "conversation") return false;
  if (STUDY_INTENTS.has(analysis.intent ?? "general")) return false;
  // A general/current-info turn that is phrased as a study question (or an
  // elaboration follow-up resolved to one) keeps structured formatting.
  const text = analysis.message ?? analysis.resolvedQuestion ?? "";
  if (text && STUDY_QUESTION_RE.test(text)) return false;
  return true;
}
