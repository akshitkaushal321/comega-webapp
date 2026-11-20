type HistoryEntry = { role: "user" | "assistant"; content: string };

export type HistorySelectionReason =
  | "empty_history"
  | "no_prior_user_turn"
  | "topic_change"
  | "relevant_history"
  | "relevant_history_truncated";

export interface HistorySelection {
  messages: HistoryEntry[];
  reason: HistorySelectionReason;
}

const STOP_WORDS = new Set(["what", "when", "where", "which", "who", "why", "how", "the", "is", "are", "was", "were", "a", "an", "of", "to", "for", "and", "or", "in", "on", "with", "its", "it", "this", "that", "their", "explain", "tell", "me", "about", "give", "please", "now"]);
const FOLLOW_UP = /\b(it|its|they|them|their|this|that|these|those|same|more|another|again|example|importance)\b/i;

function topicTerms(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((term) => !STOP_WORDS.has(term)));
}

export function topicsOverlap(left: string, right: string): boolean {
  const leftTerms = topicTerms(left);
  return [...topicTerms(right)].some((term) => leftTerms.has(term));
}

/** Keep only the latest relevant exchange; pronoun follow-ups retain their antecedent. */
export function selectRelevantHistoryWithReason(
  history: HistoryEntry[],
  latestPrompt: string,
  maxCharacters: number
): HistorySelection {
  if (!history.length || maxCharacters <= 0) return { messages: [], reason: "empty_history" };

  let lastUserIndex = -1;
  for (let index = history.length - 1; index >= 0; index--) {
    if (history[index].role === "user") { lastUserIndex = index; break; }
  }
  if (lastUserIndex < 0) return { messages: [], reason: "no_prior_user_turn" };
  const contextualFollowUp = FOLLOW_UP.test(latestPrompt);
  const currentTerms = topicTerms(latestPrompt);
  const previousTerms = topicTerms(history[lastUserIndex].content);
  const overlaps = [...currentTerms].some((term) => previousTerms.has(term));
  if (!contextualFollowUp && !overlaps) return { messages: [], reason: "topic_change" };

  const latestExchange = history.slice(lastUserIndex);
  const userTurn = latestExchange[0];
  const assistantTurn = latestExchange[1];
  const maxAssistantCharacters = maxCharacters - userTurn.content.length;

  // Keep the latest user/assistant pair coherent even when the previous answer
  // alone exceeds the aggregate budget. Previously this returned no history at
  // all because the reverse loop stopped at the oversized assistant message.
  if (assistantTurn?.role === "assistant" && assistantTurn.content.length > maxAssistantCharacters) {
    const trimmedAssistant = assistantTurn.content.slice(0, Math.max(0, maxAssistantCharacters));
    return {
      messages: trimmedAssistant
        ? [userTurn, { ...assistantTurn, content: trimmedAssistant }]
        : [userTurn, assistantTurn],
      reason: "relevant_history_truncated",
    };
  }

  let used = 0;
  const selected: HistoryEntry[] = [];
  for (let index = latestExchange.length - 1; index >= 0; index--) {
    const entry = latestExchange[index];
    if (used + entry.content.length > maxCharacters) continue;
    selected.unshift(entry);
    used += entry.content.length;
  }
  return { messages: selected, reason: "relevant_history" };
}

export function selectRelevantHistory(history: HistoryEntry[], latestPrompt: string, maxCharacters: number): HistoryEntry[] {
  return selectRelevantHistoryWithReason(history, latestPrompt, maxCharacters).messages;
}

export function isSubjectContextRelevant(subjectTitle: string, subjectDescription: string | undefined, promptAndContext: string): boolean {
  const subjectTerms = topicTerms(`${subjectTitle} ${subjectDescription || ""}`);
  const promptTerms = topicTerms(promptAndContext);
  return [...subjectTerms].some((term) => promptTerms.has(term));
}
