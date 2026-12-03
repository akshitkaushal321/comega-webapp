import type { QueryAnalysis } from "@/types/research";
import { EFFORT_PROFILES, type ReasoningEffort } from "./effort.ts";

const STOPWORDS = new Set([
  "about", "above", "after", "again", "against", "all", "also", "and", "any", "are", "because", "been",
  "being", "below", "between", "but", "can", "could", "did", "do", "does", "doing", "during", "each",
  "first", "for", "from", "get", "got", "have", "having", "here", "how", "if", "into", "is", "its",
  "just", "last", "make", "more", "most", "much", "need", "not", "now", "of", "one", "only", "or",
  "other", "over", "same", "second", "should", "some", "such", "than", "that", "the", "their", "them",
  "then", "there", "these", "they", "this", "those", "through", "third", "to", "two", "under", "until",
  "use", "using", "very", "was", "well", "were", "what", "when", "where", "which", "while", "who", "why",
  "will", "with", "would", "your",
]);

/** Common Hindi function words — excluded from keyphrases just like English stopwords. */
const HINDI_STOPWORDS = new Set([
  "क्या", "कैसे", "क्यों", "क्यूँ", "है", "हैं", "था", "थे", "हो", "होता", "होती", "होते", "का", "की",
  "के", "में", "और", "से", "को", "यह", "यही", "वह", "वही", "इस", "इसी", "उस", "उसी", "अगर", "तो",
  "भी", "ही", "नहीं", "ना", "आप", "तुम", "मैं", "हम", "उन", "उसे", "किसी", "कुछ", "बहुत", "अच्छा",
  "जैसे", "जिस", "जो", "तरह", "बात", "कर", "करता", "करती", "करते", "दो", "एक", "ये", "वो",
]);

/**
 * Roman-Hindi markers that signal Hinglish even inside a mainly English
 * sentence. Words that also exist in English ("do", "the", "me") are
 * deliberately excluded so English is never mistaken for Roman Hindi.
 */
const HINGLISH_MARKERS = [
  "kya", "kaise", "kaisa", "kaisi", "kyun", "kyon", "kyu", "kisliye", "kyunki", "matlab", "batao",
  "bata", "bataye", "bataiye", "samjhao", "samjha", "samjhaiye", "samajh", "chahiye", "chahie",
  "karna", "karke", "karte", "karti", "karta", "karo", "karein", "hota", "hoti", "hote", "hain",
  "hai", "nahi", "nahin", "mein", "mujhe", "humhe", "aapko", "tumhe", "aap", "tum", "bhai", "yaar",
  "accha", "achha", "theek", "thik", "chalo", "abhi", "phir", "aur", "iska", "iski", "iske", "uska",
  "uski", "isliye", "yehi", "wahi", "sabse", "kuch", "padhai", "jaise", "jaisa", "wala", "wali",
  "wale", "mera", "meri", "humara", "hamara", "apna", "apni", "raha", "rahi", "rahe", "tha", "thi",
  "dedo", "dena", "bolo", "bol", "suno", "dekho", "kaun", "kab", "kahan", "kitna", "kaafi", "bahut",
  "bohot", "sirf", "sab", "ek", "ko", "se", "par", "ka", "ki", "ke",
];

/** Unambiguous Hindi words: one is enough to identify Roman-script Hindi. */
const STRONG_HINGLISH = new Set([
  "kya", "kaise", "kaisa", "kaisi", "kyun", "kyon", "kyu", "kisliye", "kyunki", "matlab", "batao",
  "bataye", "bataiye", "samjhao", "samjhaiye", "chahiye", "chahie", "mujhe", "humhe", "aapko",
  "tumhe", "nahi", "nahin", "iska", "iski", "iske", "uska", "uski", "isliye", "yaar", "bhai",
  "accha", "achha", "theek", "thik", "dedo", "bolo", "suno", "dekho", "kaun", "kahan", "kitna",
  "mera", "meri", "humara", "hamara", "apna", "apni", "raha", "rahi", "rahe", "hota", "hoti",
  "hote", "karta", "karti", "karte", "karna", "karke", "karo", "karein", "padhai",
]);

const HINGLISH_RE = new RegExp(`\\b(?:${HINGLISH_MARKERS.join("|")})\\b`, "gi");

export interface LanguageProfile {
  language: QueryAnalysis["language"];
  /** 0–1 certainty that the detected language is the dominant one. */
  confidence: number;
  /** True when the message deliberately blends languages/scripts. */
  mixed: boolean;
  /** Language explicitly requested in this message ("reply in Hindi"). */
  explicit?: QueryAnalysis["language"];
}

const DEVANAGARI_RE = /\p{Script=Devanagari}/gu;
const LATIN_WORD_RE = /[A-Za-z][A-Za-z']*/g;

/**
 * Explicit language instructions. Handles English phrasing ("answer in
 * Hindi", "English please") and Hindi/Hinglish phrasing ("hindi mein bolo").
 */
const EXPLICIT_LANGUAGE_RE =
  /\b(?:reply|respond|answer|explain|write|speak|talk|continue|translate|summar\w*|elaborate)\b[^.!?\n]{0,40}?\b(?:in|into)\s+(english|hindi|hinglish)\b|\b(english|hindi|hinglish)\s+(?:mein|me|mai|m)\b(?!\s*(?:kya|kaise|kyun|nahi))|\b(?:in|into)\s+(english|hindi|hinglish)\s+(?:please|only)\b|\b(english|hindi|hinglish)\s+(?:please|only)\b/i;

const LANGUAGE_ALIASES: Record<string, QueryAnalysis["language"]> = {
  english: "en",
  hindi: "hi",
  hinglish: "hinglish",
};

export function detectExplicitLanguage(text: string): QueryAnalysis["language"] | undefined {
  const match = text.match(EXPLICIT_LANGUAGE_RE);
  if (!match) return undefined;
  const word = (match[1] || match[2] || match[3] || match[4] || "").toLowerCase();
  return LANGUAGE_ALIASES[word];
}

/**
 * Detects the dominant language and script from the user's own words.
 * Roman Hindi is scored with weighted markers so it is never classified as
 * English, while genuine English stays English.
 */
export function detectLanguageProfile(text: string): LanguageProfile {
  const explicit = detectExplicitLanguage(text);
  const devanagari = text.match(DEVANAGARI_RE)?.length || 0;
  const latinWords = text.match(LATIN_WORD_RE) || [];
  const latinLetters = latinWords.join("").length;

  // Devanagari-dominant text is Hindi; a small Hindi phrase inside a mainly
  // English sentence is mixed and reads as Hinglish.
  if (devanagari > 0) {
    const hindiShare = devanagari / Math.max(1, devanagari + latinLetters);
    if (hindiShare >= 0.3) {
      return { language: "hi", confidence: 0.95, mixed: latinLetters > 0, explicit };
    }
    return { language: "hinglish", confidence: 0.75, mixed: true, explicit };
  }

  let score = 0;
  let strong = 0;
  let markers = 0;
  for (const word of latinWords) {
    const token = word.toLowerCase();
    if (STRONG_HINGLISH.has(token)) {
      strong += 1;
      score += 2;
      markers += 1;
    } else if (HINGLISH_MARKERS.includes(token)) {
      score += 1;
      markers += 1;
    }
  }

  if (strong > 0 || score >= 2 || (markers > 0 && score >= latinWords.length * 0.25)) {
    const confidence = Math.min(0.96, 0.6 + score * 0.08);
    return {
      language: "hinglish",
      confidence,
      mixed: latinWords.length > markers,
      explicit,
    };
  }

  // "Why?", "aur batao" (handled above) and other very short inputs carry no
  // reliable language signal — the caller resolves them from history.
  if (latinWords.length <= 2) {
    return { language: "en", confidence: 0.35, mixed: false, explicit };
  }

  return { language: "en", confidence: 0.9, mixed: devanagari > 0, explicit };
}

export function detectLanguage(text: string): QueryAnalysis["language"] {
  const profile = detectLanguageProfile(text);
  return profile.explicit ?? profile.language;
}

/** Language used for the reply, resolved from this message plus recent turns. */
export function resolveResponseLanguage(
  text: string,
  recentHistory: ConversationTurn[] = []
): LanguageProfile {
  const profile = detectLanguageProfile(text);
  if (profile.explicit) {
    return { ...profile, language: profile.explicit, confidence: 1, mixed: false };
  }
  // A clear signal in the current message always wins.
  if (profile.confidence >= 0.6) return profile;

  // Otherwise inherit the student's most recent language, so a short
  // follow-up ("why?", "और?") keeps the language of the conversation.
  for (let index = recentHistory.length - 1; index >= 0; index -= 1) {
    const turn = recentHistory[index];
    if (turn.role !== "user") continue;
    const earlier = detectLanguageProfile(turn.content);
    if (earlier.explicit) return { ...earlier, language: earlier.explicit, confidence: 1 };
    if (earlier.confidence >= 0.6 || earlier.language === "hi") return earlier;
  }

  return profile;
}

/** Compact, shared language contract for every generator (tutor, quiz, cards). */
export function languageDirective(
  language: QueryAnalysis["language"],
  options: { json?: boolean } = {}
): string {
  const body =
    language === "hi"
      ? `LANGUAGE — HINDI (Devanagari): Write every human-readable part of the response in natural, conversational Devanagari Hindi. Keep code, formulas, proper nouns and established technical terms in English when that is how they are normally used. Never transliterate the answer into Roman script.`
      : language === "hinglish"
        ? `LANGUAGE — HINGLISH (Roman Hindi + English): Write every human-readable part of the response in natural conversational Hinglish, using Roman script exactly like the student. Blend English technical terms and academic vocabulary into Roman Hindi naturally. Do NOT switch to Devanagari and do NOT answer in pure formal English.`
        : `LANGUAGE — ENGLISH: Write every human-readable part of the response in natural English. Keep code, formulas, proper nouns and technical terms unchanged.`;

  const consistency = `LANGUAGE CONSISTENCY: Use this one language and script for the entire response, including headings, lists, examples, explanations and follow-ups. Do not switch language or script mid-answer. Only change language if the student explicitly asks for it in this message.`;

  const jsonRule = options.json
    ? ` JSON RULE: keep JSON keys in English and translate only the human-readable values (prompts, choices, explanations, rationales, titles).`
    : "";

  return `${body}\n${consistency}${jsonRule}`;
}

const FORMAL_TONE_RE =
  /\b(kindly|could you|would you|regarding|therefore|moreover|sincerely|respectfully|sir|ma'am|would be grateful|request you)\b|kripya|कृपया|आप ji/i;
const CASUAL_TONE_RE =
  /\b(yo|hey|sup|lol|lmao|bro|dude|gonna|wanna|yeah|yep|nah|cool|awesome|haha|guys|pls|plz|btw|idk|tbh|yaar|bhai|chalo|accha|theek|batao|bata)\b/i;

/** Detects the user's register so the reply can match their voice. */
export function detectTone(text: string): QueryAnalysis["tone"] {
  if (FORMAL_TONE_RE.test(text)) return "formal";
  if (CASUAL_TONE_RE.test(text)) return "casual";
  // Short academic questions ("What is ATP?") must stay neutral — length is
  // only a fallback for short reactions with no academic signal.
  if (detectIntent(text) !== "general") return "neutral";
  const trimmed = text.trim();
  if (trimmed.length <= 24 && !/[.!?]/.test(trimmed)) return "casual";
  return "neutral";
}

const NEGATIVE_EMOTION_RE =
  /\b(lonely|sad|depressed|anxious|anxiety|stressed|tired|exhausted|worried|upset|frustrated|alone|scared|afraid|failure|failed|tension|thaka|thak|bored)\b/i;
const POSITIVE_EMOTION_RE =
  /\b(happy|excited|proud|grateful|thankful|delighted|good news|great news|accha lag|khush)\b/i;
const CONFUSION_EMOTION_RE =
  /\b(confus|confusing|confused|didn'?t (?:quite )?understand|did not understand|don'?t understand|don'?t get|samajh nahi|nakal|bewildered|lost me|doesn'?t (?:make|fit)|not clear)\b/i;
const FEELING_RE = /\b(i feel|i'm feeling|i am feeling|feeling|मुझे .* लग|महसूस)\b/i;

/** Emotional signal for Personality; NLP detects it, Personality only reacts. */
export function detectEmotion(text: string): NonNullable<QueryAnalysis["emotion"]> {
  if (NEGATIVE_EMOTION_RE.test(text)) return "negative";
  if (POSITIVE_EMOTION_RE.test(text)) return "positive";
  // Confusion is an emotional-adjacent state: it must not be read as negative
  // distress, and it deserves its own gentle guidance downstream.
  if (CONFUSION_EMOTION_RE.test(text)) return "confusion";
  if (FEELING_RE.test(text)) return "supportive";
  return "neutral";
}

export function detectVerbosityRequest(text: string): QueryAnalysis["verbosityRequest"] {
  if (/\b(shorter|brief|concise|chhota|chhoti|kam words|tl;?dr)\b/i.test(text)) return "shorter";
  if (/\b(longer|more detail|in detail|elaborate|zyada|detail se)\b/i.test(text)) return "longer";
  if (/\b(simpler|simple words|easy words|samjhao easy|aasan bhasha)\b/i.test(text)) return "simpler";
  return undefined;
}

export function detectIntent(text: string): QueryAnalysis["intent"] {
  const lower = text.toLowerCase();
  // Most specific / time-sensitive intents first, so a phrase like "solve for
  // x using the formula" cannot be swallowed by the generic procedure rule.
  if (/\b(latest|today|current|currently|now|recent|news|202[0-9])\b/.test(lower)) return "current_info";
  if (/\b(compare|comparison|difference|differences|versus|vs\.?|similar|contrast|differentiate)\b/.test(lower)) return "comparison";
  if (/\b(how to|steps?|procedure|implement|algorithm|walk me through)\b/.test(lower)) return "procedure";
  if (/\b(calculate|compute|value of|solve|formula|equation|find the value|derive|derivation)\b/.test(lower)) return "calculation";
  if (/\b(why|reason|cause|causes|because|what makes|how does|how do|mechanism|kyun|kyon|kisliye|kaise)\b/.test(lower)) return "causal";
  if (/\b(quiz|exam|mcq|revision|revise|practice questions?)\b/.test(lower)) return "exam_prep";
  if (/\b(what is|what are|define|definition|meaning|who is|who was|explain|describe)\b|क्या|kya\b/.test(lower)) return "definition";
  return "general";
}

/** Tokenize both Latin and Devanagari text — Hindi questions need retrieval terms too. */
function tokenizeTerms(text: string): string[] {
  const latin = text.toLowerCase().match(/\b[a-z][a-z0-9-]{2,}\b/g) || [];
  const devanagari = text.match(/[\u0900-\u097F]{3,}/g) || [];
  return [...latin, ...devanagari];
}

function isStopword(term: string): boolean {
  return STOPWORDS.has(term) || HINDI_STOPWORDS.has(term);
}

export function extractKeyphrases(text: string, subjectTitle = ""): string[] {
  const counts = new Map<string, number>();
  tokenizeTerms(text).forEach((word) => {
    if (isStopword(word) || word.length < 3) return;
    counts.set(word, (counts.get(word) || 0) + 1);
  });
  tokenizeTerms(subjectTitle).forEach((word) => {
    if (isStopword(word)) return;
    counts.set(word, (counts.get(word) || 0) + 2);
  });
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([word]) => word);
}

export type FollowUpKind = NonNullable<QueryAnalysis["followUpKind"]>;

export interface FollowUpClassification {
  isFollowUp: boolean;
  kind: FollowUpKind;
  ambiguous: boolean;
}

type ConversationTurn = { role: "user" | "assistant"; content: string };

/** Small helper so a resolved pronoun reads like a topic, not a whole sentence. */
const RESOLUTION_STOP_WORDS = new Set([
  "explain", "describe", "tell", "about", "give", "please", "what", "why", "how",
  "when", "where", "which", "who", "the", "and", "for", "with", "from", "this",
  "that", "your", "into", "does", "doesn't", "work", "works", "baat", "hai",
  "kya", "kaise", "aur", "batao", "matlab", "iska", "iski", "isliye",
]);

const REACTION_RE = /^(acha|accha|achha|ok|okay|okk|theek|haan|hmm|oh|ohho|really|sach|wah|aisi baat|aisa hi|matlab)\b|^aisi baat hai kya/i;
const CORRECTION_RE = /^(nahi|no|actually|i mean|mera matlab|maine kaha|galat|wrong|sahi nahi)\b/i;
const CONTINUATION_RE = /^(aur batao|batao aur|tell me more|go on|continue|one more|another|also|aur|phir|and then)\b/i;
const ELABORATION_RE = /^(simpler|simply|shorter|briefer|elaborate|details|in detail|make it|say it|try again|explain it)\b/i;
const ANAPHORIC_RE = /\b(it|its|this|that|those|these|them|their|he|she|same|above|previous|iska|iski|isliye|ye|wo|wahi|yehi|pichhle|what about|how about|the second|the first|the last)\b/i;
const BARE_WHY_RE = /^(why|how so|how|kyun|kyon|kaise)\s*[?.!]*$/i;
const TOPIC_OWNED_RE = /\b(of|about|on|for)\s+[a-z\u0900-\u097F]{3,}/i;

function compactTopic(text: string): string {
  const terms = tokenizeTerms(text)
    .filter((term) => !RESOLUTION_STOP_WORDS.has(term) && !isStopword(term))
    .slice(0, 3);
  return terms.join(" ");
}

function hasOwnTopic(question: string): boolean {
  return compactTopic(question).length > 0 && TOPIC_OWNED_RE.test(question);
}

/**
 * Determine what kind of continuation this message is. A question carrying
 * its own topic ("Why does photosynthesis happen?") is new even when it uses
 * a causal word; a short reference ("Why?") is a follow-up.
 */
export function classifyFollowUp(question: string): FollowUpClassification {
  const trimmed = question.trim();
  const ownAcademic = hasOwnTopic(trimmed) && detectIntent(trimmed) !== "general";
  // "Explain X and write code for it" states its own topic; the trailing "it"
  // is not a request to continue an unrelated previous exchange.
  const words = trimmed.split(/\s+/);
  const weakTailReference =
    /\b(it|this|that|its)\s*[?.!]*$/i.test(trimmed) &&
    /\s+and\s+/i.test(trimmed) &&
    words.length >= 8;
  // A reference immediately after the verb ("Explain it simply") points back;
  // one inside a message with its own subject ("Research SpaceX and its
  // launches") is part of that new request.
  const ownSubjectRequest =
    /^(research|explain|describe|compare|analyse|analyze|tell me|what is|what are|define|show me)\b/i.test(
      trimmed
    ) && words.length >= 4;
  const earlyReference = ANAPHORIC_RE.test(words.slice(0, 3).join(" "));
  const explicitVisual = /\b(show me|image|photo|picture|diagram)\b/i.test(trimmed);
  const anaphoric =
    !weakTailReference &&
    (BARE_WHY_RE.test(trimmed) ||
      earlyReference ||
      (explicitVisual && ANAPHORIC_RE.test(trimmed)) ||
      (!ownSubjectRequest && ANAPHORIC_RE.test(trimmed)));

  if (ownAcademic && !anaphoric) {
    return { isFollowUp: false, kind: "new", ambiguous: false };
  }
  if (REACTION_RE.test(trimmed)) {
    return { isFollowUp: true, kind: "reaction", ambiguous: false };
  }
  if (CORRECTION_RE.test(trimmed)) {
    return { isFollowUp: true, kind: "correction", ambiguous: false };
  }
  if (CONTINUATION_RE.test(trimmed)) {
    return { isFollowUp: true, kind: "continuation", ambiguous: false };
  }
  if (ELABORATION_RE.test(trimmed)) {
    return { isFollowUp: true, kind: "elaboration", ambiguous: false };
  }
  if (anaphoric) {
    return { isFollowUp: true, kind: "reference", ambiguous: false };
  }
  // A bare "give me an example" has no topic of its own; "give an example of
  // photosynthesis" is a fresh request and is already excluded above.
  if (
    /\b(example|examples)\b/i.test(trimmed) &&
    trimmed.split(/\s+/).length <= 5 &&
    !TOPIC_OWNED_RE.test(trimmed)
  ) {
    return { isFollowUp: true, kind: "elaboration", ambiguous: false };
  }
  return { isFollowUp: false, kind: "new", ambiguous: false };
}

/** True when a message points back at something said earlier in the chat. */
export function isFollowUpRequest(question: string): boolean {
  return classifyFollowUp(question).isFollowUp;
}

/**
 * Resolve a follow-up against relevant history rather than blindly the last
 * message. Reactions/elaborations use the previous assistant statement;
 * references use the most recent topical user turn. When several distinct
 * antecedents exist, ambiguity is surfaced instead of forcing one topic.
 */
export function resolveFollowUp(
  question: string,
  recentQuestions: string[],
  recentHistory: ConversationTurn[] = []
): string {
  const trimmed = question.trim();
  const followUp = classifyFollowUp(trimmed);
  if (!followUp.isFollowUp) return trimmed;

  const lastAssistant = [...recentHistory].reverse().find((item) => item.role === "assistant");
  const useAssistantStatement =
    followUp.kind === "reaction" ||
    followUp.kind === "correction" ||
    followUp.kind === "elaboration" ||
    followUp.kind === "continuation";
  const antecedent = useAssistantStatement
    ? lastAssistant?.content || [...recentQuestions].reverse().find((item) => item.trim().length > 8)
    : [...recentQuestions].reverse().find((item) => item.trim().length > 8);

  const topic = compactTopic(antecedent || "");
  if (followUp.kind === "reaction") return trimmed;
  if (!topic) return trimmed;

  if (followUp.kind === "correction") {
    return `${topic} — ${trimmed} (correcting the previous answer)`;
  }
  if (followUp.kind === "continuation" || followUp.kind === "elaboration") {
    return `${topic} — ${trimmed}`;
  }

  const pronounPattern = /\b(it|its|that|those|this|these|them|their)\b/gi;
  const resolved = trimmed.replace(pronounPattern, () => topic);
  if (resolved.trim().toLowerCase() === topic.toLowerCase()) return trimmed;
  return `${topic} — ${resolved}`;
}

/** True when several plausible antecedents exist and a clarification is safer. */
function hasAmbiguousAntecedents(recentQuestions: string[]): boolean {
  const topics = recentQuestions
    .map((item) => compactTopic(item))
    .filter(Boolean)
    .slice(-3);
  return new Set(topics).size > 1;
}

export function expandQueries(input: {
  question: string;
  keyphrases: string[];
  subjectTitle: string;
  intent: QueryAnalysis["intent"];
}): string[] {
  const { question, keyphrases, subjectTitle, intent } = input;
  const subject = subjectTitle.trim();
  const terms = keyphrases.slice(0, 5).join(" ");
  const intentSuffix: Record<QueryAnalysis["intent"], string> = {
    definition: "definition explanation",
    comparison: "comparison differences",
    procedure: "steps tutorial",
    exam_prep: "study notes exam preparation",
    current_info: "latest current information",
    calculation: "formula worked example",
    causal: "why explanation mechanism",
    general: "academic reference",
  };
  const queries = [
    question,
    [subject, terms].filter(Boolean).join(" "),
    `${subject} ${terms} ${intentSuffix[intent]}`.trim(),
    `${question} ${terms}`.trim(),
  ];
  return [...new Set(queries.filter((query) => query.trim().length > 2))].slice(0, 4);
}

export function summarizeSnippet(text: string, maxChars = 320): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxChars) return cleaned;
  const cut = cleaned.slice(0, maxChars);
  const lastSentence = cut.search(/[^.!?]+[.!?](?=\s|$)/g);
  const boundary = cut.lastIndexOf(". ");
  const end = boundary > maxChars * 0.5 ? boundary + 1 : lastSentence > 0 ? lastSentence : maxChars;
  return `${cleaned.slice(0, end).trim()}…`;
}

/** Deterministic complexity signal — the same question scores the same way at every effort. */
export function detectComplexity(question: string): QueryAnalysis["complexity"] {
  const words = question.trim().split(/\s+/).filter(Boolean).length;
  const clauses = (question.match(/[,;]|\b(and|but|also|then|while|whereas|however)\b/gi) || []).length;
  const reasoning =
    (question.match(/\b(why|how does|analyse|analyze|compare|evaluate|derive|calculate|compute|solve|trade-?offs?|vs\.?|versus|evidence|assumptions?)\b/gi) ||
      []).length;
  const signals = clauses + reasoning + (words >= 18 ? 1 : 0) + (words >= 30 ? 1 : 0);
  if ((clauses >= 1 && reasoning >= 1) || signals >= 3) return "complex";
  if (signals >= 1 || words >= 10) return "moderate";
  return "simple";
}

/** Secondary intents for multi-part questions, limited by the effort profile. */
export function detectSecondaryIntents(
  question: string,
  primary: QueryAnalysis["intent"],
  limit: number
): QueryAnalysis["intent"][] {
  if (limit <= 0) return [];
  const found = new Set<QueryAnalysis["intent"]>();
  const patterns: Array<[QueryAnalysis["intent"], RegExp]> = [
    ["comparison", /\b(compare|versus|vs\.?|difference|differences)\b/i],
    ["causal", /\b(why|because|cause|mechanism|analyse|analyze|analysis|trade-?offs?)\b|how\s+.{0,30}\bwork/i],
    ["calculation", /\b(solve|calculate|compute|formula)\b/i],
    ["procedure", /\b(steps?|how to|implement)\b/i],
    ["definition", /\b(what is|what are|define|meaning|explain|describe)\b/i],
    ["exam_prep", /\b(exam|quiz|revision|notes)\b/i],
  ];
  for (const [intent, pattern] of patterns) {
    if (intent !== primary && pattern.test(question)) found.add(intent);
  }
  return [...found].slice(0, limit);
}

const MANDATORY_CONSTRAINT_PATTERNS: RegExp[] = [
  /\bmust(?:\s+not)?\b/i,
  /\bhave to\b/i,
  /\bneed to\b/i,
  /\brequired\b/i,
  /\bmandatory\b/i,
  /\bcannot\b|\bcan't\b/i,
  /\bdon't\b|\bdo not\b/i,
  /\bnever\b/i,
  /\bavoid\b/i,
  /\bwithout\b/i,
  /\bexclude\b/i,
  /\bforbidden\b/i,
  /\bnot allowed\b/i,
  /\bno more than\b/i,
  /\bat most\b/i,
  /\bmaximum\b|\bmax(?:imum)?\b/i,
  /\bunder\s+[$]?\d/i,
  /\bbelow\s+[$]?\d/i,
  /\bless than\s+[$]?\d/i,
  /\bup to\s+[$]?\d/i,
  /\bat least\s+[$]?\d/i,
  /\bminimum\b|\bmin(?:imum)?\b/i,
  /\bmore than\s+[$]?\d/i,
  /\bover\s+[$]?\d/i,
  /\babove\s+[$]?\d/i,
  /\bgreater than\s+[$]?\d/i,
  /\bexactly\s+[$]?\d/i,
  /\blimit(?:\s+of)?\s+[$]?\d/i,
  /\bcap(?:\s+of)?\s+[$]?\d/i,
  /\bbudget(?:\s+of)?\s+[$]?\d/i,
  /\bwithin\s+\d/i,
  /\bdeadline\b/i,
  /\bby\s+(?:\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
  /\bonly\s+\d/i,
  /\bno\s+\w+\s+(?:allowed|permitted)\b/i,
];

const PREFERENCE_CONSTRAINT_PATTERNS: RegExp[] = [
  /\bprefer(?:ably|red)?\b/i,
  /\bideally\b/i,
  /\bwould (?:like|love|prefer)\b/i,
  /\bif possible\b/i,
  /\bnice to have\b/i,
  /\boptional(?:ly)?\b/i,
  /\btry to\b/i,
  /\baim (?:for|to)\b/i,
  /\bwould be (?:good|great|nice)\b/i,
];

/**
 * Deterministically extract user constraints from a message and classify them
 * as mandatory (must be respected) vs. preferences (soft goals). No LLM call.
 * Used to keep the model from silently violating explicit requirements.
 */
export function extractConstraints(text: string): { mandatory: string[]; preferences: string[] } {
  const mandatory: string[] = [];
  const preferences: string[] = [];
  const seen = new Set<string>();

  const clauses = text
    .split(/[\n.!?;]+|\s+(?:but|however|although|while)\s+/i)
    .flatMap((clause) => clause.split(/\s+(?:and|with|without)\s+/i))
    .map((clause) => clause.trim())
    .filter((clause) => clause.length >= 4);

  for (const clause of clauses) {
    const lower = clause.toLowerCase().replace(/\s+/g, " ");
    const isMandatory = MANDATORY_CONSTRAINT_PATTERNS.some((pattern) => pattern.test(lower));
    const isPreference = PREFERENCE_CONSTRAINT_PATTERNS.some((pattern) => pattern.test(lower));
    if (!isMandatory && !isPreference) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    const cleaned = clause.replace(/\s+/g, " ").slice(0, 140);
    if (isMandatory) mandatory.push(cleaned);
    else preferences.push(cleaned);
  }

  return {
    mandatory: mandatory.slice(0, 8),
    preferences: preferences.slice(0, 8),
  };
}

export function analyseQuestion(
  question: string,
  subjectTitle = "",
  recentQuestions: string[] = [],
  recentHistory: ConversationTurn[] = [],
  effort: ReasoningEffort = "medium"
): QueryAnalysis {
  const followUp = classifyFollowUp(question);
  const profile = EFFORT_PROFILES[effort];
  const contextTurns = profile.analysis.contextTurns;
  const resolvedQuestion = resolveFollowUp(
    question,
    recentQuestions.slice(-contextTurns),
    recentHistory.slice(-contextTurns * 2)
  );
  const intent = detectIntent(resolvedQuestion);
  // Detect language/tone from the user's OWN words — the resolved question is
  // prefixed with an earlier turn and would skew both signals. Short follow-ups
  // inherit the language of the ongoing conversation.
  const languageProfile = resolveResponseLanguage(question, recentHistory);
  const language = languageProfile.language;
  const tone = detectTone(question);
  const ambiguousFollowUp =
    followUp.kind !== "new" &&
    (recentQuestions.length === 0 || hasAmbiguousAntecedents(recentQuestions));
  const keyphrases = extractKeyphrases(resolvedQuestion, subjectTitle).slice(
    0,
    profile.analysis.entityLimit
  );
  const queries = expandQueries({ question: resolvedQuestion, keyphrases, subjectTitle, intent }).slice(
    0,
    profile.analysis.queryExpansion
  );
  const complexity = detectComplexity(question);
  const secondaryIntents = detectSecondaryIntents(
    question,
    intent,
    profile.analysis.maxSecondaryIntents
  );
  const responseDepth: QueryAnalysis["responseDepth"] =
    effort === "low"
      ? "brief"
      : effort === "high"
        ? complexity === "simple"
          ? "structured"
          : "comprehensive"
        : complexity === "simple"
          ? "brief"
          : "structured";

  // Constraint awareness: deterministically extract mandatory vs. preference
  // constraints so downstream systems never silently violate them.
  const constraints = extractConstraints(question);
  // A constraint-heavy request is at least moderate complexity.
  const adjustedComplexity =
    constraints.mandatory.length >= 2 && complexity === "simple"
      ? "moderate"
      : complexity;

  return {
    intent,
    keyphrases,
    language,
    languageConfidence: languageProfile.confidence,
    mixedLanguage: languageProfile.mixed,
    languageExplicit: Boolean(languageProfile.explicit),
    tone,
    isFollowUp: followUp.isFollowUp,
    followUpKind: followUp.kind,
    ambiguousFollowUp,
    emotion: detectEmotion(question),
    verbosityRequest: detectVerbosityRequest(question),
    resolvedQuestion,
    queries,
    effort,
    complexity: adjustedComplexity,
    secondaryIntents,
    responseDepth,
    constraints,
  };
}

export type RequestKind = "conversation" | "research";

/** Questions about Comega itself are answered from the system prompt, not the web. */
const META_PATTERN =
  /^(who are you|what are you|are you (?:chatgpt|gpt|gemini|claude|an? (?:ai|assistant|bot))|who (?:created|made|built|is your (?:creator|founder|owner))|what can you do|what is your name|your name|how old are you|where are you from)\b/i;

/** Short greetings, thanks and acknowledgements — essentially the whole message. */
const PURE_CASUAL_PATTERN =
  /^(hi|hello|hey|yo|hii|helo|good (?:morning|afternoon|evening|night)|how are you|how's it going|hows it going|what's up|whats up|what's up with you|how was your day|thanks|thank you|thx|thank u|appreciate it|bye|goodbye|see ya|see you|good night|gn|ok|okay|k|cool|nice|great|yes|yeah|yep|no|nope|sure|alright|fine|tell me a joke)[!.\s]*$/i;

/** Pure reaction / acknowledgement chatter — no information requested. */
const CHATTER_PATTERN =
  /^(?:interesting|got it|i see|makes sense|wow|oh|ah|hmm+|hm+|lol|lmao|haha+|hehe+|nice one|good one|well said|exactly|true|agreed|indeed|fair enough|right|alright|okay|ok|sure|cool|nice|great|perfect|awesome|amazing|keep going|continue|go on|go ahead|carry on|what next|what'?s next|so what next|(?:alright|ok|okay)[,\s]+(?:so\s+)?what(?:'s| is)? next|what now|anything else|that'?s (?:great|nice|cool|amazing|interesting|fair)(?:[,\s]+(?:keep going|continue|go on))?|good to know|will do|sounds good|i get it|i understand|understood|no way|for real|really|seriously|are you sure|you sure|nice)[!.,\s]*$/i;

/** Chit-chat or personal interactions that don't need the web. */
const PERSONAL_CHAT_PATTERN =
  /^(?:(?:do|did|would|are|can|could|will) you (?:like|love|enjoy|prefer|think|believe|feel|want|have|watch|play|eat|listen|sleep)\b|what do you (?:think|feel|believe)\b|what(?:'s| is) your (?:favou?rite|opinion|name|day)\b|what(?:'s| is) up with you\b)|^(?:can|could|would) you (?:please )?tell (?:me )?(?:a|another) joke\b/i;

/** First-person / personal-life small talk (not a study request). */
const SMALL_TALK_PATTERN =
  /^(?:i|i'm|i've|i'd|my|we|we're|me|honestly|just|well|so|hi|hey|haha|hehe|lol|that|this)\b/i;
const PERSONAL_LIFE_PATTERN =
  /\b(?:day at|at work|my (?:friend|friends|family|mom|dad|brother|sister|parents|dog|cat|weekend|day|night|job|school|college)|watched|movie|netflix|chilling|hanging out|nothing much|not much|exhausted|drained|weekend|last night|yesterday)\b/i;
/** Casual acknowledgement of the previous answer. */
const ACKNOWLEDGEMENT_PATTERN =
  /\b(?:i get it|got it|get what you mean|makes sense|understood|totally agree|fair enough|that makes sense|thanks|thank you|appreciate it)\b/i;
/** Explicit instruction to explain/answer — overrides an acknowledgement. */
const EXPLICIT_REQUEST_PATTERN =
  /\b(?:explain|define|describe|compare|contrast|summari[sz]e|summary|how|why|when|where|which|solve|calculate|derive|difference|differences|tell me about|more detail|elaborate)\b/i;

/** Personal feeling statements are chatter, even when longer. */
const FEELING_PATTERN =
  /^(i feel|i'm feeling|i am feeling|i'm (?:tired|stressed|bored|happy|sad|good|fine)|feeling )\b/i;
const EMOTIONAL_PATTERN =
  /\b(feel|feeling|felt|stressed|tired|bored|happy|sad|anxious|anxiety|worried|lonely|excited|nervous|depressed|frustrated|upset|proud|grateful|thankful|tension|exhausted|drained|sleepy|annoyed|angry)\b/i;
/** The message is about the speaker's own state, not a knowledge question. */
const PERSONAL_EMOTIONAL_PATTERN = /^(?:i|i'm|im|i am|we|we're|we are|my|me|feeling|honestly)\b/i;

/** Greetings and self-introductions stay internal — they are not study queries. */
const GREETING_PATTERN = /^(hi|hello|hey|yo|namaste|good (?:morning|afternoon|evening))[!.,\s]/i;

/**
 * A strict self-introduction ("My name is Akshit", "I'm Akshit") rather than
 * any sentence that merely starts with "I am" (e.g. "I am studying biology").
 */
function isSelfIntroduction(raw: string): boolean {
  const match = /^(?:hi|hello|hey)?[,\s]*(?:my name is|i am|i'm)\s+(.+)$/i.exec(raw.trim());
  if (!match) return false;
  const rest = match[1].trim().replace(/[.!]+$/, "");
  return /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?$/.test(rest);
}

/**
 * Words that mark a genuine information request. Used only to protect real
 * questions from being dismissed as a reaction/acknowledgement.
 */
const KNOWLEDGE_SEEK_PATTERN =
  /\b(what|why|how|when|where|which|who|whose|whom|explain|define|describe|compare|contrast|analys[ei]s|analyse|analyze|summari[sz]e|summary|list|difference|differences|meaning|example|examples|formula|steps|process|reasons?|causes?|types?|advantages?|disadvantages?|derive|solve|calculate|compute|discuss|evaluate|kaise|kyun|kyu|matlab|samjhao|samjha|padhao)\b/i;

/** Product/account questions come from Comega's own system prompt and DB, not the web. */
const INTERNAL_PRODUCT_PATTERN =
  /\b(comega|cpie|sism|akshit kaushal|pricing|subscription|password|log ?in|sign ?in)\b/i;

/** Signals that a follow-up asks for more depth on the current study topic. */
const FOLLOWUP_STUDY_PATTERN =
  /\b(tell me more|explain (?:it|that|this)|elaborate|what about|how about|the (?:second|third|first|last|next) (?:point|part|step|reason|example)|another (?:example|point|reason)|go deeper|more detail|in detail)\b/i;

/** A bare follow-up that only points back at the previous answer ("Why?", "How so?"). */
const PURE_REFERENCE_PATTERN =
  /^(?:why|how|how so|how come|and|so|then|what|really|seriously)(?:\s+(?:is|was|are|does|do|did|about|with|it|that|this|so))*[!.\s]*$/i;

/**
 * Decides whether a message should trigger external web research.
 *
 * RAG is ON by default: any real question — however short ("What is ML?",
 * "Photosynthesis") — retrieves evidence. Only genuine conversation stays
 * internal: greetings, thanks, reactions, small talk, personal feelings,
 * self-introductions and Comega product/account questions.
 */
export function classifyRequestKind(question: string, analysis: QueryAnalysis): RequestKind {
  const raw = question.trim();
  const text = raw.toLowerCase().replace(/[!?.]+$/, "");
  const wordCount = text.split(/\s+/).filter(Boolean).length;

  // 1. Identity, product and account questions come from Comega's own knowledge.
  if (META_PATTERN.test(text) || INTERNAL_PRODUCT_PATTERN.test(text)) return "conversation";

  // 2. Greetings, thanks, acknowledgement chatter, small talk, self-introductions
  //    and personal feelings are conversation — never web research.
  if (
    PURE_CASUAL_PATTERN.test(text) ||
    CHATTER_PATTERN.test(text) ||
    PERSONAL_CHAT_PATTERN.test(text) ||
    GREETING_PATTERN.test(text) ||
    isSelfIntroduction(raw)
  ) {
    return "conversation";
  }
  // Personal-life small talk and casual acknowledgements of the previous answer
  // are conversation even when they are long.
  if (!/\?\s*$/.test(raw)) {
    if (SMALL_TALK_PATTERN.test(text) && PERSONAL_LIFE_PATTERN.test(text) && !KNOWLEDGE_SEEK_PATTERN.test(text)) {
      return "conversation";
    }
    if (ACKNOWLEDGEMENT_PATTERN.test(text) && !EXPLICIT_REQUEST_PATTERN.test(text)) {
      return "conversation";
    }
  }
  if (FEELING_PATTERN.test(text)) return "conversation";
  if (
    PERSONAL_EMOTIONAL_PATTERN.test(text) &&
    EMOTIONAL_PATTERN.test(text) &&
    !KNOWLEDGE_SEEK_PATTERN.test(text) &&
    wordCount <= 20
  ) {
    return "conversation";
  }

  // 3. Turns that only operate on the previous answer stay internal:
  //    reactions/acknowledgements, pure rewrites and short references.
  //    A reaction that actually asks something ("ok but why...") is not a reaction.
  if (analysis.followUpKind === "reaction") {
    return KNOWLEDGE_SEEK_PATTERN.test(text) ? "research" : "conversation";
  }
  if (analysis.followUpKind === "elaboration") return "conversation";
  // A short reference is conversation only if it merely points back at the
  // previous answer. "What about its disadvantages?" asks for new evidence.
  if (analysis.followUpKind === "reference" && wordCount <= 4 && PURE_REFERENCE_PATTERN.test(text)) {
    return "conversation";
  }
  if (
    analysis.followUpKind === "continuation" &&
    wordCount <= 4 &&
    !FOLLOWUP_STUDY_PATTERN.test(text)
  ) {
    return "conversation";
  }

  // 4. A bare question word with no topic ("What?", "Why?") needs clarification,
  //    not a web search.
  if (wordCount <= 2 && analysis.keyphrases.length === 0 && !analysis.isFollowUp) {
    return "conversation";
  }

  // 5. Everything else — every substantive or knowledge-seeking request — uses RAG.
  //    This is deliberately the default: RAG must not depend on intent !== "general"
  //    or on a minimum length.
  return "research";
}

/** Style contract injected into the system prompt for every reply. */
export function languageGuidance(params: {
  language: QueryAnalysis["language"];
  tone: QueryAnalysis["tone"];
  compact?: boolean;
  isFollowUp?: boolean;
  followUpKind?: QueryAnalysis["followUpKind"];
  ambiguousFollowUp?: boolean;
}): string {
  const { language, tone, compact, isFollowUp, followUpKind, ambiguousFollowUp } = params;

  const followUpGuidance =
    followUpKind === "reaction"
      ? "This is a conversational reaction to your previous answer. Acknowledge it naturally and move on — do not explain the phrase itself and do not treat it as a new study question."
      : followUpKind === "correction"
        ? "The student is correcting your previous interpretation. Update that interpretation and answer the corrected question directly."
        : followUpKind === "continuation"
          ? "Continue the previous discussion with additional relevant information. Do not restart from the beginning."
          : followUpKind === "elaboration"
            ? "Rewrite your previous answer exactly as requested (shorter, simpler, longer, or with an example) while keeping the same topic."
            : followUpKind === "reference"
              ? "This is a short reference to the previous exchange. Resolve 'it', 'its', 'this', 'aur', 'iska' and similar words against that context and answer directly."
              : isFollowUp
                ? "This is a follow-up: resolve words like 'it', 'this', 'that', 'aur', 'iska', 'ye' against the previous turn and answer directly."
                : "Treat the latest message as the authoritative question.";

  const registerHint =
    language === "hi"
      ? `Mirror the student's register: use "आप" if they use "आप", "तुम" if they use "तुम". Never produce stiff, translated-sounding or Sanskritized Hindi — write the way a good tutor actually speaks.`
      : language === "hinglish"
        ? `If they are casual, use words like "batao", "samjho", "kya", "hai", "karte hain" naturally. Do NOT pad the answer with unnecessary English just to sound formal, and never translate word-for-word.`
        : `Mirror the student's register — relaxed and concise when they write casually, precise and professional when they write formally. No forced formalities or stiffness.`;
  const byLanguage = `${languageDirective(language)}\n${registerHint}`;

  const byTone =
    tone === "casual"
      ? `TONE: Casual and friendly. Short, everyday wording. Match their energy without overdoing enthusiasm.`
      : tone === "formal"
        ? `TONE: Calm, precise and respectful. Structured but still human — never cold or bureaucratic.`
        : `TONE: Warm, clear and intelligent. Conversational by default.`;

  return `${byLanguage}
${byTone}
CONVERSATION QUALITY (always):
- You are a tutor AND a student friend — warm, upbeat, genuinely invested in them getting it. Sound like a real person talking, not a template. Never open with "Sure!", "Great question!", "Certainly!", "As an AI" or repeat the student's question back to them.
- Let a little personality show through the wording, not decoration: at most one small emoji, and only when it genuinely fits. Never stiff, never over-the-top.
- Build on what is already in the conversation. Never restate information the student has already been given, and never ask them to repeat something already available in the chat.
- ${followUpGuidance}
${ambiguousFollowUp ? "- The reference could point to more than one earlier topic. If you cannot resolve it confidently, ask ONE short clarifying question before answering — do not guess or attach an unrelated topic." : ""}
- Skip unnecessary disclaimers and caveats. Be clear, helpful and concise.
${compact ? "- Keep it to ONE medium-length, small-text paragraph (roughly 3–5 sentences) with at most one small emoji and at most a couple of bold words. No headings or lists." : ""}`;
}

/** Returns sentences that carry no numbered source marker when sources exist. */
export function getUnsupportedSentences(answer: string, sourcesCount: number): string[] {
  if (sourcesCount === 0) return [];
  return answer
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 45 && !/\[\d+\]/.test(sentence));
}
