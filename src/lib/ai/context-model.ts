/**
 * Comega context model — deterministic, meaning-aware conversation selection.
 *
 * This layer consumes NLP outputs (entities, intent, follow-up signals) and
 * builds a coherent context window. It never calls a model and never rewrites
 * the current question; reference resolution stays in the NLP system.
 */

import {
  detectIntent,
  extractKeyphrases,
  classifyFollowUp,
  detectTopicChange,
  type TopicCluster,
} from "./nlp.ts";

export type HistoryEntry = { role: "user" | "assistant"; content: string };

export interface ConversationExchange {
  index: number;
  user: HistoryEntry;
  assistant?: HistoryEntry;
}

export interface ContextAnalysisInput {
  resolvedQuestion: string;
  entities?: string[];
  intent?: string;
  isFollowUp?: boolean;
  followUpKind?: string;
  ambiguous?: boolean;
  /** Topic change detection result, if computed by the caller. */
  topicChange?: { isNewTopic: boolean; confidence: number; matchedCluster?: TopicCluster };
  /** When true, keep context even across topic switches (caller forced context retention). */
  keepContext?: boolean;
}

export interface ScoredExchange {
  exchange: ConversationExchange;
  score: number;
  topics: string[];
  overlap: number;
  distance: number;
  reason: "entity" | "intent" | "follow_up" | "correction" | "recent" | "excluded";
}

export interface ContextSelection {
  exchanges: ConversationExchange[];
  messages: HistoryEntry[];
  topics: string[];
  ambiguous: boolean;
  truncated: boolean;
  compressed: boolean;
}

export function buildExchanges(history: HistoryEntry[]): ConversationExchange[] {
  const exchanges: ConversationExchange[] = [];
  for (let index = 0; index < history.length; index += 1) {
    const entry = history[index];
    if (entry.role !== "user" || !entry.content.trim()) continue;
    const assistantEntries: HistoryEntry[] = [];
    let cursor = index + 1;
    while (cursor < history.length && history[cursor].role === "assistant") {
      if (history[cursor].content.trim()) assistantEntries.push(history[cursor]);
      cursor += 1;
    }
    exchanges.push({
      index: exchanges.length,
      user: entry,
      assistant: assistantEntries.length ? assistantEntries[assistantEntries.length - 1] : undefined,
    });
  }
  return exchanges;
}

function uniqueTerms(terms: string[]): string[] {
  return [...new Set(terms.map((term) => term.toLowerCase()).filter(Boolean))];
}

function overlapCount(left: string[], right: string[]): number {
  const set = new Set(right);
  return left.filter((term) => set.has(term)).length;
}

const DECISION_MARKERS =
  /\b(answer|conclusion|therefore|so|key|important|main|first|second|finally|means|because|result|note|remember)\b|इसलिए|मुख्य|निष्कर्ष/i;

/** Keep the sentences that carry the topic's entities and decisions. */
export function compressExchange(
  exchange: ConversationExchange,
  maxCharacters: number,
  entities: string[] = []
): ConversationExchange {
  const assistantText = exchange.assistant?.content || "";
  if (!exchange.assistant || exchange.user.content.length + assistantText.length <= maxCharacters) {
    return exchange;
  }

  const userRoom = Math.min(exchange.user.content.length, Math.floor(maxCharacters * 0.4));
  const userContent = exchange.user.content.slice(0, userRoom).trim();
  const room = Math.max(40, maxCharacters - userContent.length - 1);
  const sentences = assistantText.split(/(?<=[.!?।])\s+/).filter(Boolean);
  const kept: string[] = [];
  let used = 0;
  for (const sentence of [...sentences].reverse()) {
    const entityHits = overlapCount(entities, extractKeyphrases(sentence));
    const weight = entityHits * 3 + (DECISION_MARKERS.test(sentence) ? 2 : 0);
    if (weight === 0 && used > room * 0.5) continue;
    if (used + sentence.length > room) continue;
    kept.unshift(sentence.trim());
    used += sentence.length + 1;
  }
  const compressed = kept.join(" ") || sentences[0]?.slice(0, room).trim() || "";
  return {
    ...exchange,
    user: { ...exchange.user, content: userContent },
    assistant: { ...exchange.assistant, content: `${compressed}${compressed.length < assistantText.length ? "…" : ""}` },
  };
}

/**
 * Score exchanges by meaning signals rather than raw keyword count. Newer
 * exchanges, shared entities, matching intent and genuine follow-up chains
 * raise relevance; a clear topic change suppresses unrelated history.
 */
export function scoreExchanges(
  exchanges: ConversationExchange[],
  input: ContextAnalysisInput
): ScoredExchange[] {
  const currentEntities = uniqueTerms(
    input.entities?.length ? input.entities : extractKeyphrases(input.resolvedQuestion)
  );
  const currentIntent = input.intent || detectIntent(input.resolvedQuestion);
  const followUp = input.isFollowUp ?? classifyFollowUp(input.resolvedQuestion).isFollowUp;
  const correction = input.followUpKind === "correction";
  const newest = exchanges.length - 1;

  // Detect topic change from the input if the caller provided it; otherwise
  // derive it inline from the resolved question and exchange topics.
  const topicChange = input.topicChange ?? detectTopicChange(
    input.resolvedQuestion,
    exchanges.map((e) => e.user.content),
    exchanges.map((e) => ({ role: "user" as const, content: e.user.content }))
  );

  return exchanges.map((exchange) => {
    const text = `${exchange.user.content} ${exchange.assistant?.content || ""}`;
    const topics = extractKeyphrases(text).slice(0, 6);
    const overlap = overlapCount(currentEntities, topics);
    const distance = newest - exchange.index;
    const intentMatch = detectIntent(exchange.user.content) === currentIntent && currentIntent !== "general";
    let score = overlap * 10 + (intentMatch ? 3 : 0) + (exchange.assistant ? 2 : 0) + Math.max(0, 4 - distance) * 0.5;
    let reason: ScoredExchange["reason"] = overlap > 0 ? "entity" : intentMatch ? "intent" : "recent";

    // A genuine topic switch should not carry unrelated prior-topic context,
    // unless the caller explicitly requested context retention (keepContext).
    if (topicChange.isNewTopic && topicChange.confidence > 0.7 && !input.keepContext) {
      score -= 25;
      reason = "excluded";
    }
    // Returning to an older topic cluster: boost exchanges from that cluster.
    else if (topicChange.matchedCluster && exchange.user.content.toLowerCase().includes(topicChange.matchedCluster.topic)) {
      score += 12;
      reason = "follow_up";
    }
    else if (followUp) {
      if (correction) {
        score += distance === 0 ? 24 : -20;
        reason = distance === 0 ? "correction" : "excluded";
      } else if (distance <= 8 && (overlap > 0 || distance === 0)) {
        score += 14 - distance * 4;
        reason = "follow_up";
      } else {
        score -= 10;
        reason = "excluded";
      }
    } else if (overlap === 0 && currentEntities.length > 0) {
      // Paraphrased references may share no keywords with earlier exchanges;
      // penalise but do not fully exclude them so long-range context survives.
      score -= 8;
      reason = "excluded";
    }

    return { exchange, score, topics, overlap, distance, reason };
  });
}

/** Select a coherent context window within a character budget. */
export function selectContextExchanges(
  history: HistoryEntry[],
  input: ContextAnalysisInput,
  maxCharacters: number,
  compress = false
): ContextSelection {
  const exchanges = buildExchanges(history);
  if (!exchanges.length || maxCharacters <= 0) {
    return { exchanges: [], messages: [], topics: [], ambiguous: false, truncated: false, compressed: false };
  }

  const followUp = input.isFollowUp ?? classifyFollowUp(input.resolvedQuestion).isFollowUp;
  const topicChange = input.topicChange ?? detectTopicChange(
    input.resolvedQuestion,
    exchanges.map((e) => e.user.content),
    exchanges.map((e) => ({ role: "user" as const, content: e.user.content }))
  );

  const scored = scoreExchanges(exchanges, { ...input, topicChange });

  const eligible = scored
    .filter(
      (item) =>
        item.overlap > 0 ||
        (followUp && item.distance <= 8 && (item.reason === "follow_up" || item.reason === "correction"))
    )
    .sort((a, b) => b.score - a.score);

  const topics = uniqueTerms(eligible.flatMap((item) => item.topics)).slice(0, 8);
  const competing = eligible.filter((item) => item.overlap > 0 && item.distance <= 2);
  const ambiguous =
    Boolean(input.ambiguous) ||
    (Boolean(input.isFollowUp) && new Set(competing.map((item) => item.topics.join(" "))).size > 1);

  const chosen = new Map<number, ConversationExchange>();
  let used = 0;
  let truncated = false;
  let compressed = false;
  for (const item of eligible) {
    let selected = item.exchange;
    let cost = selected.user.content.length + (selected.assistant?.content.length || 0);
    if (compress && cost > maxCharacters - used) {
      const remaining = maxCharacters - used;
      if (remaining < 40) {
        truncated = true;
        break;
      }
      selected = compressExchange(selected, remaining, input.entities || []);
      compressed = true;
      cost = selected.user.content.length + (selected.assistant?.content.length || 0);
    }
    if (used + cost > maxCharacters && chosen.size > 0) {
      truncated = true;
      break;
    }
    chosen.set(selected.index, selected);
    used += cost;
  }

  const ordered = [...chosen.values()].sort((a, b) => a.index - b.index);
  const messages: HistoryEntry[] = [];
  for (const exchange of ordered) {
    messages.push(exchange.user);
    if (exchange.assistant) messages.push(exchange.assistant);
  }
  return { exchanges: ordered, messages, topics, ambiguous, truncated, compressed };
}
