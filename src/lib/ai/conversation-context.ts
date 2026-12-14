import { classifyFollowUp, detectIntent, extractKeyphrases } from "./nlp.ts";
import {
  selectContextExchanges,
  type ContextAnalysisInput,
  type HistoryEntry,
} from "./context-model.ts";

export type { HistoryEntry } from "./context-model";

export type HistorySelectionReason =
  | "empty_history"
  | "no_prior_user_turn"
  | "topic_change"
  | "relevant_history"
  | "relevant_history_truncated";

export interface HistorySelection {
  messages: HistoryEntry[];
  reason: HistorySelectionReason;
  /** Active topics carried by the selected exchanges. */
  topics?: string[];
  /** True when several interpretations of the reference remain plausible. */
  ambiguous?: boolean;
  /** True when exchange content was compressed to fit the budget. */
  compressed?: boolean;
}

export interface HistorySelectionOptions {
  /** NLP signals for the current turn — entities, intent, follow-up kind. */
  analysis?: ContextAnalysisInput;
  /** Compress long exchanges instead of dropping them when over budget. */
  compress?: boolean;
}

function fallbackAnalysis(latestPrompt: string, keepContext: boolean): ContextAnalysisInput {
  const followUp = classifyFollowUp(latestPrompt);
  return {
    resolvedQuestion: latestPrompt,
    entities: extractKeyphrases(latestPrompt),
    intent: detectIntent(latestPrompt),
    isFollowUp: keepContext || followUp.isFollowUp,
    followUpKind: followUp.kind,
    ambiguous: false,
  };
}

/**
 * Build a relevant history window. Meaning-aware scoring come from the context
 * model; NLP supplies entities, intent and follow-up signals. The functional
 * signature is unchanged, with optional structured options added.
 */
export function selectRelevantHistoryWithReason(
  history: HistoryEntry[],
  latestPrompt: string,
  maxCharacters: number,
  keepContext = false,
  options: HistorySelectionOptions = {}
): HistorySelection {
  if (!history.length || maxCharacters <= 0) return { messages: [], reason: "empty_history" };
  if (!history.some((entry) => entry.role === "user" && entry.content.trim())) {
    return { messages: [], reason: "no_prior_user_turn" };
  }

  const analysis = options.analysis || fallbackAnalysis(latestPrompt, keepContext);
  const selection = selectContextExchanges(
    history,
    {
      ...analysis,
      topicChange: analysis.topicChange
        ? { isNewTopic: analysis.topicChange.isNewTopic, confidence: analysis.topicChange.confidence }
        : undefined,
      // When no explicit analysis is provided, keepContext is the only signal
      // that the caller wants context retained across topic switches.
      keepContext: !options.analysis && keepContext,
    },
    maxCharacters,
    Boolean(options.compress)
  );

  if (!selection.messages.length) return { messages: [], reason: "topic_change" };

  return {
    messages: selection.messages,
    reason: selection.truncated ? "relevant_history_truncated" : "relevant_history",
    topics: selection.topics,
    ambiguous: selection.ambiguous,
    compressed: selection.compressed,
  };
}

export function selectRelevantHistory(history: HistoryEntry[], latestPrompt: string, maxCharacters: number): HistoryEntry[] {
  return selectRelevantHistoryWithReason(history, latestPrompt, maxCharacters).messages;
}

export function topicsOverlap(left: string, right: string): boolean {
  const leftTerms = extractKeyphrases(left);
  return extractKeyphrases(right).some((term) => leftTerms.includes(term));
}

export function isSubjectContextRelevant(
  subjectTitle: string,
  subjectDescription: string | undefined,
  promptAndContext: string
): boolean {
  const subjectTerms = extractKeyphrases(`${subjectTitle} ${subjectDescription || ""}`);
  const promptTerms = extractKeyphrases(promptAndContext);
  return subjectTerms.some((term) => promptTerms.includes(term));
}
