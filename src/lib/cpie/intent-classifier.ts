/**
 * Intent classification for analytics events.
 *
 * Single deterministic gate that decides whether a chat message counts as a
 * *learning* event for CPIE/dashboard purposes. Greetings, small talk,
 * jokes, and personal chatter must never become study activity, subject
 * progress, or quiz recommendations — while genuine study questions
 * (including Hinglish) always pass.
 *
 * Used in three places, defence in depth:
 * 1. Tutor client: skip emitting `topic_studied` for casual messages.
 * 2. Server (`persistComegaEvent`): drop casual `topic_studied` events even
 *    if a client emits them anyway.
 * 3. Dashboard aggregation: exclude historical casual rows from Recent
 *    Activity / Subject Progress / AI Study Picks at read time.
 */

export type ChatIntent = "greeting" | "casual" | "learning";

export interface ChatIntentResult {
  intent: ChatIntent;
  isLearning: boolean;
  /** Short machine-readable reason, safe to store in event metadata. */
  reason: string;
}

const GREETING_PATTERNS: RegExp[] = [
  /^(hi|hii+|hey|hello|hola|namaste|namaskar|yo|hiya|heya)\b[!.]*(there|comega|ai|bot|friend)?[!.]*$/,
  /^(good\s+(morning|afternoon|evening|night))\b[!.]*$/,
  /^how\s+(are|r)\s+(you|u)\b[!.?]*$/,
  /^how('s| is)\s+(it|yourself|your day)\s+going\b[!.?]*$/,
  /^how\s+do\s+you\s+feel\b[!.?]*$/,
  /^what'?s\s+up\b[!.?]*$/,
  /^what'?s\s+(going|happening|new)\b[!.?]*$/,
  /^kya\s+(chal|ho)\s+raha\b[!.?]*$/,
  /^kaise\s+ho\b[!.?]*$/,
  /^(thanks?|thank\s+you|thx|ty|ok|okay|cool|nice|great|awesome|good|fine|alright|hmm|huh)\b[!.]*$/,
  /^(bye|goodbye|see\s+you|gtg|gotta\s+go)\b[!.]*$/,
  /^(lol|haha+|hehe+|rofl|lmao)\b[!.]*$/,
  /^who\s+are\s+you\b[!.?]*$/,
  /^what\s+is\s+your\s+name\b[!.?]*$/,
  /^how\s+old\s+are\s+you\b[!.?]*$/,
  /^where\s+are\s+you\s+(from|located)\b[!.?]*$/,
  /^i\s+(am|feel)\s+(bored|sad|tired|sleepy|happy|lonely|stressed)\b[!.]*$/,
  /^i'?m\s+(bored|sad|tired|sleepy|happy|lonely|stressed)\b[!.]*$/,
];

const CASUAL_PATTERNS: RegExp[] = [
  /\b(how are you|what'?s up|how'?s it going)\b/,
  /\b(tell me a joke|make me laugh|joke of the day)\b/,
  /\b(i am bored|i'?m bored|i am sad|i feel lonely)\b/,
  /\b(who are you|what is your name|how old are you)\b/,
  /^(aur|or)\s+(batao|suna|kya\s+chal\s+raha)\b/,
];

const LEARNING_MARKERS: RegExp[] = [
  /\b(explain|definition|define|describe|summar(y|ize|ise)|teach|learn|study|revise|understand|elaborate|note(s)?\s+on)\b/,
  /\bhow\s+(does|do|is|are|did|can|should|would|to)\b.+\?/,
  /\bwhat\s+(is|are|was|were|causes?|happens?|happened)\b/,
  /\bwhy\s+(does|do|is|are|did|can)\b.+\?/,
  /\b(difference|distinguish|compare|contrast)\b.+\b(between|and|vs|versus)\b/,
  /\b(solve|calculate|derive|proof|prove|equation|formula|example|examples)\b/,
  /\b(quiz|test\s+me|practice\s+questions?|mock\s+test)\b/,
  /\b(meaning|means|matlab|arth)\s+of\b/,
  /\b(kya\s+hota\s+hai|kya\s+hai|kaise\s+hota\s+hai|samjhao|samjha|batao|padhao|padha)\b/,
  /\?$/,
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'?-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strip a leading greeting so "Hi, explain paging" is judged on its content. */
function stripGreetingPrefix(normalized: string): string {
  return normalized
    .replace(/^(hi+|hey|hello|hola|namaste|yo)\b[!.]*(there|comega)?[!.]*[,]?\s*/, "")
    .trim();
}

const SIMPLE_FACTUAL_PATTERNS: RegExp[] = [
  /^(what|who|when|where|which)\s+(is|are|was|were|do|does|did)\b/,
  /^(who|when|where)\s+(wrote|invented|discovered|founded|born|died|made|created)\b/,
  /^(define|meaning of|full form of|short note on)\b/,
  /^(yes|no|is|are|was|were|do|does|did|can|could|should|will|would)\b[^?]*\?$/,
];

const COMPLEX_MARKERS =
  /\b(compare|difference|distinguish|versus|vs\.?|better than|more (effective|efficient|suitable)|why|how\s+(does|do|is|are|did|can|should|would)\b.*\b(work|works|working|happen|happens|occur|occurs)|solve|calculate|derive|prove|proof|summar|explain|chapter|page\s*\d|notes?|pdf|document|essay|relationship|mechanism|process of)\b/;

/**
 * Simple factual questions ("What is paging?", "Who wrote…?", "Define…")
 * that a model can answer directly without research or deep orchestration.
 * Deliberately conservative: mechanism/compare/solve/essay-shaped asks and
 * anything referencing the student's own material stay on the full path.
 */
export function isSimpleFactualQuery(rawText: string): boolean {
  const text = stripGreetingPrefix(normalize(rawText ?? ""));
  if (!text) return false;
  const words = text.split(" ").filter(Boolean);
  if (words.length > 9) return false;
  if (COMPLEX_MARKERS.test(text)) return false;
  return SIMPLE_FACTUAL_PATTERNS.some((pattern) => pattern.test(text));
}

export function classifyChatIntent(rawText: string): ChatIntentResult {
  const text = normalize(rawText ?? "");
  if (!text) return { intent: "casual", isLearning: false, reason: "empty" };

  const stripped = stripGreetingPrefix(text);
  if (!stripped) return { intent: "greeting", isLearning: false, reason: "greeting-only" };

  for (const pattern of GREETING_PATTERNS) {
    if (pattern.test(stripped)) return { intent: "greeting", isLearning: false, reason: "greeting-pattern" };
  }
  for (const pattern of CASUAL_PATTERNS) {
    if (pattern.test(stripped)) return { intent: "casual", isLearning: false, reason: "casual-pattern" };
  }

  const wordCount = stripped.split(" ").filter(Boolean).length;
  const hasLearningMarker = LEARNING_MARKERS.some((pattern) => pattern.test(stripped));

  if (hasLearningMarker) {
    return { intent: "learning", isLearning: true, reason: "learning-marker" };
  }
  // Short fragments without any study signal are conversation, not learning.
  if (wordCount <= 3) {
    return { intent: "casual", isLearning: false, reason: "short-no-learning-signal" };
  }
  // Longer substantive messages that aren't small talk are treated as study
  // discussion (e.g. "Discuss the working of a refrigerator in detail").
  return { intent: "learning", isLearning: true, reason: "substantive-message" };
}

/**
 * Strict title check for stored analytics rows: true only when the stored
 * topic/title is *itself* just a greeting/small talk (e.g. topic "Hi",
 * "How are you?"). Longer titles that merely start with a greeting word
 * (from real questions) are kept.
 */
export function isCasualStoredTopic(topic: string | null | undefined): boolean {
  if (!topic) return false;
  const text = normalize(topic);
  if (!text) return false;
  // Only pattern matches count here: stored titles are often short genuine
  // topics ("Paging", "Virtual memory basics") that must be preserved.
  return (
    GREETING_PATTERNS.some((pattern) => pattern.test(text)) ||
    CASUAL_PATTERNS.some((pattern) => pattern.test(text))
  );
}
