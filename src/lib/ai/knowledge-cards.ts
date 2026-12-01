/**
 * Contextual Knowledge Cards Engine
 *
 * Analyzes the student's question, the complete generated response, and recent
 * conversation history to:
 * 1. Extract main concepts, entities, headings, and topics already covered.
 * 2. Resolve follow-up questions against conversation history to preserve the
 *    original subject.
 * 3. Generate domain-specific, unexplored knowledge-gap candidates via the
 *    existing AI infrastructure (Groq/Gemini).
 * 4. Score candidates on semantic relevance, contextual continuity, educational
 *    value, and novelty — rejecting generic templates, repeated concepts,
 *    unrelated topics, and keyword-only matches.
 * 5. Return up to 3 high-value extensions (or fewer if 3 genuine extensions
 *    cannot be identified), each with a contextual follow-up query.
 */

import {
  analyseQuestion,
  classifyFollowUp,
  detectIntent,
  extractKeyphrases,
  languageDirective,
  resolveFollowUp,
} from "./nlp.ts";
import { selectContextExchanges, type HistoryEntry } from "./context-model.ts";
import { EFFORT_PROFILES } from "./effort.ts";
import { generateTutorChat as generateGroqChat } from "./groq.ts";
import { generateTutorChat as generateGeminiChat } from "./gemini.ts";

export type KnowledgeCardLanguage = "en" | "hi" | "hinglish";

export interface KnowledgeCard {
  id: string;
  title: string;
  description: string;
  /** Contextual query sent to the tutor when the card is clicked. */
  query: string;
}

export interface KnowledgeCardInput {
  question: string;
  answer: string;
  subjectTitle?: string;
  language?: KnowledgeCardLanguage;
  /** Recent conversation turns before this Q&A, used to preserve subject on follow-ups. */
  history?: HistoryEntry[];
}

export interface KnowledgeCardCandidate {
  title: string;
  description: string;
  query: string;
  connection?: string;
  gapType?: string;
  concepts?: string[];
}

export interface CandidateScoreBreakdown {
  semanticRelevance: number;
  contextualContinuity: number;
  educationalValue: number;
  novelty: number;
  totalScore: number;
  rejectedReason?: string;
}

export interface ScoredKnowledgeCard extends KnowledgeCard {
  scores: CandidateScoreBreakdown;
}

export interface ResponseAnalysis {
  anchorSubject: string;
  currentFocus: string;
  resolvedQuestion: string;
  isFollowUp: boolean;
  intent: string;
  coveredConcepts: string[];
  coveredHeadings: string[];
  entities: string[];
  relevantHistory: HistoryEntry[];
}

export interface KnowledgeCardOptions {
  /** Optional dependency-injected candidate generator for deterministic tests. */
  generateCandidates?: (
    input: KnowledgeCardInput,
    analysis: ResponseAnalysis
  ) => Promise<KnowledgeCardCandidate[]> | KnowledgeCardCandidate[];
  /** Timeout in ms for the AI candidate generation call. */
  timeoutMs?: number;
}

const CARD_MODELS_CHEAP_FIRST = [
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
];

const QUESTION_PREFIX =
  /^(?:what is|what are|who is|who was|define|explain|describe|tell me about|about|overview of|basics of|fundamentals of|how does|how do|why does|why do|research|investigate|analyse|analyze|compare|the|a|an)\s+/i;

/** Generic filler patterns that must always be rejected. */
const GENERIC_CARD_PATTERNS: RegExp[] = [
  /^real[- ]world applications of\b/i,
  /^key people and organi[sz]ations behind\b/i,
  /^limitations and challenges of\b/i,
  /^how .+ began and evolved$/i,
  /^common misconceptions about\b/i,
  /^ethical questions around\b/i,
  /^recent research and what'?s next for\b/i,
  /^how .+ connects to other ideas$/i,
  /^(?:more about|overview of|introduction to|basics of|fundamentals of|summary of|learn more about|explore more|general)\b/i,
  /^(?:applications|history|limitations|misconceptions|ethics|research|connections) of\b/i,
];

/** Broad surface words that should never count as semantic subject grounding on their own. */
const GENERIC_DOMAIN_WORDS = new Set([
  "system", "systems", "process", "processes", "factor", "factors", "model", "models",
  "method", "methods", "type", "types", "concept", "concepts", "topic", "topics",
  "theory", "theories", "effect", "effects", "example", "examples", "impact", "role",
  "function", "functions", "structure", "structures", "part", "parts", "power",
  "energy", "light", "data", "work", "works", "history", "future", "overview",
  "basics", "analysis", "study", "studies", "research", "application", "applications",
]);

const MIN_TOTAL_SCORE = 0.55;
const MIN_SEMANTIC_RELEVANCE = 0.4;
const MIN_NOVELTY = 0.45;
const DEFAULT_AI_TIMEOUT_MS = 7000;

function normalizeTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9\u0900-\u097F]+/g) || []).filter(
    (token) => token.length >= 2
  );
}

function contentTokens(text: string): string[] {
  const keyphrases = new Set(extractKeyphrases(text));
  const raw = normalizeTokens(text);
  // Keep acronyms/short proper tokens (e.g. "ai", "ml") and keyphrases
  return [...new Set(raw.filter((t) => keyphrases.has(t) || (t.length >= 2 && t.length <= 5 && /^[a-z0-9]+$/.test(t))))];
}

function jaccardOverlap(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  const intersection = left.filter((item) => rightSet.has(item)).length;
  const union = new Set([...left, ...right]).size;
  return union === 0 ? 0 : intersection / union;
}

/** Extract clean subject phrase from a question. */
function extractSubjectPhrase(question: string, subjectTitle?: string): string {
  const cleaned = question
    .trim()
    .replace(/[?.!]+$/, "")
    .replace(QUESTION_PREFIX, "")
    .replace(/\b(in simple (?:terms|words)|for beginners|with examples?|please|simply|briefly)\b/gi, "")
    .replace(/\s+(?:work|works|working|happen|happens|mean|means)$/i, "")
    .trim();

  const keywords = new Set(extractKeyphrases(cleaned));
  const words = cleaned
    .replace(/[^a-zA-Z0-9\u0900-\u097F\s'-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const ordered = words.filter((w) => keywords.has(w.toLowerCase()) || /^[A-Z]{2,}$/.test(w)).slice(0, 4);
  if (ordered.length > 0) return ordered.join(" ");

  const short = words.slice(0, 4).join(" ");
  if (short && short.replace(/[^a-z0-9\u0900-\u097F]/gi, "").length >= 2) return short;

  if (subjectTitle?.trim()) {
    const titleTerms = extractKeyphrases(subjectTitle).slice(0, 3);
    if (titleTerms.length > 0) return titleTerms.join(" ");
  }
  return "";
}

/** Extract markdown headings and bolded topic leads from a response. */
function extractHeadings(answer: string): string[] {
  const headings = new Set<string>();
  const mdHeadingRe = /^#{1,4}\s+(.+)$/gm;
  let match: RegExpExecArray | null;
  while ((match = mdHeadingRe.exec(answer)) !== null) {
    const clean = match[1].replace(/[*_`]/g, "").trim();
    if (clean.length >= 2 && clean.length <= 80) headings.add(clean);
  }
  const boldLeadRe = /^\s*(?:[-*•]\s*|\d+\.\s*)?\*\*([^*]{2,70}?)\*\*\s*(?:[:—–-]|$)/gm;
  while ((match = boldLeadRe.exec(answer)) !== null) {
    const clean = match[1].trim();
    if (clean.length >= 2 && clean.length <= 70) headings.add(clean);
  }
  return [...headings];
}

/** Extract named entities, acronyms, and multi-word proper nouns. */
function extractEntities(text: string): string[] {
  const entities = new Set<string>();
  // Acronyms (GPU, CUDA, AMD, AI, ATP, DNA, etc.)
  const acronyms = text.match(/\b[A-Z]{2,}[A-Z0-9]*\b/g) || [];
  for (const acr of acronyms) entities.add(acr);

  // Capitalized phrases (e.g., "Jensen Huang", "Calvin Cycle", "French Revolution")
  const properPhrases = text.match(/\b[A-Z][a-zA-Z0-9-]*(?:\s+[A-Z][a-zA-Z0-9-]*){0,2}\b/g) || [];
  for (const phrase of properPhrases) {
    if (phrase.length >= 3 && !/^(The|This|That|These|Those|What|When|Where|Which|How|Why|In|On|At|For|With|From|And|But|Or)$/.test(phrase)) {
      entities.add(phrase);
    }
  }
  return [...entities].slice(0, 24);
}

/**
 * Step 1 & 2: Analyze the question, complete response, and conversation history
 * to resolve follow-ups, preserve the original subject, and extract covered
 * concepts, entities, headings, and topics.
 */
export function analyzeQuestionAndResponse(input: KnowledgeCardInput): ResponseAnalysis {
  const history = (input.history || []).filter((h) => h.content?.trim());
  const followUp = classifyFollowUp(input.question);
  const recentUserQuestions = history.filter((h) => h.role === "user").map((h) => h.content);

  let relevantHistory: HistoryEntry[] = [];
  if (history.length > 0) {
    const selection = selectContextExchanges(
      history,
      {
        resolvedQuestion: input.question,
        entities: extractKeyphrases(input.question, input.subjectTitle || ""),
        intent: detectIntent(input.question),
        isFollowUp: followUp.isFollowUp,
        followUpKind: followUp.kind,
      },
      4000,
      true
    );
    relevantHistory = selection.messages;
  }

  const nlpAnalysis = analyseQuestion(
    input.question,
    input.subjectTitle || "",
    recentUserQuestions,
    relevantHistory
  );

  const resolvedQuestion =
    followUp.isFollowUp && relevantHistory.length > 0
      ? resolveFollowUp(input.question, recentUserQuestions, relevantHistory)
      : input.question.trim();

  // Preserve the original subject from the earliest relevant user turn on follow-ups.
  const firstRelevantUserTurn = relevantHistory.find((h) => h.role === "user")?.content;
  const currentSubject = extractSubjectPhrase(input.question, input.subjectTitle);
  const rootSubject = firstRelevantUserTurn
    ? extractSubjectPhrase(firstRelevantUserTurn, input.subjectTitle)
    : "";

  const anchorSubject =
    followUp.isFollowUp && rootSubject
      ? rootSubject
      : currentSubject || rootSubject || input.subjectTitle?.trim() || "this topic";

  const currentFocus = currentSubject || anchorSubject;

  const coveredHeadings = extractHeadings(input.answer);
  const priorAssistantText = relevantHistory
    .filter((h) => h.role === "assistant")
    .map((h) => h.content)
    .join("\n");

  const combinedResponse = `${input.answer}\n${priorAssistantText}`;
  const entities = extractEntities(`${input.question} ${anchorSubject} ${input.answer}`);
  const answerKeyphrases = extractKeyphrases(combinedResponse, "");
  const coveredConcepts = [
    ...new Set([
      ...coveredHeadings.map((h) => h.toLowerCase()),
      ...answerKeyphrases,
      ...entities.map((e) => e.toLowerCase()),
    ]),
  ];

  return {
    anchorSubject,
    currentFocus,
    resolvedQuestion,
    isFollowUp: followUp.isFollowUp,
    intent: nlpAnalysis.intent,
    coveredConcepts,
    coveredHeadings,
    entities,
    relevantHistory,
  };
}

/** Bound long answers while keeping the opening, headings, and conclusion. */
function compactResponseForPrompt(answer: string, maxChars = 6000): string {
  const trimmed = answer.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const head = trimmed.slice(0, Math.floor(maxChars * 0.6));
  const tail = trimmed.slice(-Math.floor(maxChars * 0.35));
  return `${head}\n\n[...middle omitted...]\n\n${tail}`;
}

function parseCandidatePayload(raw: string): KnowledgeCardCandidate[] {
  const cleaned = raw.replace(/```json/gi, "").replace(/```/g, "").trim();
  const objStart = cleaned.indexOf("{");
  const objEnd = cleaned.lastIndexOf("}");
  if (objStart >= 0 && objEnd > objStart) {
    try {
      const parsed = JSON.parse(cleaned.slice(objStart, objEnd + 1)) as {
        candidates?: unknown[];
      };
      if (Array.isArray(parsed.candidates)) {
        return normalizeRawCandidates(parsed.candidates);
      }
    } catch {
      // Fall through to array extraction
    }
  }
  const arrStart = cleaned.indexOf("[");
  const arrEnd = cleaned.lastIndexOf("]");
  if (arrStart >= 0 && arrEnd > arrStart) {
    try {
      const parsed = JSON.parse(cleaned.slice(arrStart, arrEnd + 1)) as unknown[];
      if (Array.isArray(parsed)) return normalizeRawCandidates(parsed);
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeRawCandidates(items: unknown[]): KnowledgeCardCandidate[] {
  const out: KnowledgeCardCandidate[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = String(record.title || "").trim();
    const description = String(record.description || "").trim();
    const query = String(record.query || "").trim();
    if (!title || !query) continue;
    out.push({
      title,
      description: description || `Explore ${title} in more depth.`,
      query,
      connection: typeof record.connection === "string" ? record.connection.trim() : undefined,
      gapType: typeof record.gapType === "string" ? record.gapType.trim() : undefined,
      concepts: Array.isArray(record.concepts)
        ? record.concepts.map((c) => String(c).trim()).filter(Boolean)
        : undefined,
    });
  }
  return out;
}

/**
 * Generate domain-specific, unexplored knowledge-gap candidates using the
 * existing Groq / Gemini infrastructure.
 */
async function generateCandidatesWithAI(
  input: KnowledgeCardInput,
  analysis: ResponseAnalysis,
  timeoutMs: number
): Promise<KnowledgeCardCandidate[]> {
  const language: KnowledgeCardLanguage = input.language || "en";
  const historySummary = analysis.relevantHistory.length
    ? analysis.relevantHistory
        .slice(-4)
        .map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content.slice(0, 260)}`)
        .join("\n")
    : "";

  const systemInstruction = `You are Comega's Contextual Knowledge Card Engine.
Your job is to propose up to 4-5 high-value, domain-specific follow-up topics that deepen the student's understanding of the original subject WITHOUT repeating anything already covered.

${languageDirective(language, { json: true })}

STRICT RULES:
1. Analyze the student's question, conversation context, and the complete generated response.
2. Identify the main concepts, entities, facts, and headings ALREADY covered — NEVER suggest a topic that repeats or paraphrases what was already explained.
3. Identify meaningful, concrete knowledge gaps directly connected to the original subject ("${analysis.anchorSubject}").
   - Example reasoning:
     * Question: "What is NVIDIA?" (response covers GPUs, CUDA, company history) -> "GPU manufacturing", "AMD competition", "NVIDIA's AI ecosystem".
     * Question: "What is photosynthesis?" (response covers definition & basic process) -> "Limiting factors", "Ecological importance", "Photosynthesis experiments".
     * Question: "What is democracy?" (response covers definition & principles) -> "Democratic institutions", "Electoral systems", "Challenges to democracy".
4. FORBIDDEN generic templates: NEVER output vague/generic titles like "Real-world applications of X", "Key people and organisations behind X", "Limitations and challenges of X", "Common misconceptions about X", "Ethical questions around X", "Recent research and what's next", "How X connects to other ideas", or "Overview of X". Every title must be specific to the subject's actual domain!
5. Preserve the original subject ("${analysis.anchorSubject}") on follow-up questions.
6. Each "query" must be a natural, standalone question about that exact topic that works in the existing AI Tutor conversation (e.g., "How does TSMC manufacture NVIDIA's GPUs?").
7. If fewer than 3 genuinely relevant, non-repetitive extensions exist, return fewer (or an empty array) rather than inventing weak or unrelated cards.
8. Return ONLY valid JSON with no markdown fences:
{
  "covered": ["concept 1", "concept 2"],
  "candidates": [
    {
      "title": "2-6 word specific topic title",
      "description": "One concise sentence on why this extends the answer.",
      "query": "Standalone contextual question for the AI Tutor?",
      "connection": "How this connects to the original question and response.",
      "gapType": "mechanism|ecosystem|comparison|experiment|institution|factor|architecture|challenge|application",
      "concepts": ["key concept 1", "key concept 2"]
    }
  ]
}`;

  const userPrompt = [
    `Original Subject: ${analysis.anchorSubject}`,
    input.subjectTitle ? `Course/Subject Area: ${input.subjectTitle}` : "",
    historySummary ? `Conversation History:\n${historySummary}` : "",
    `Student Question: ${input.question}`,
    analysis.isFollowUp ? `Resolved Question: ${analysis.resolvedQuestion}` : "",
    analysis.coveredHeadings.length
      ? `Already Covered Headings (DO NOT REPEAT): ${analysis.coveredHeadings.join(", ")}`
      : "",
    `Already Covered Key Concepts (DO NOT REPEAT): ${analysis.coveredConcepts.slice(0, 16).join(", ")}`,
    `Complete Generated Response:\n${compactResponseForPrompt(input.answer)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const messages = [{ role: "user" as const, content: userPrompt }];
    let raw = "";

    const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());
    if (hasGroqKey) {
      try {
        raw = await generateGroqChat({
          messages,
          systemInstruction,
          modelOrder: CARD_MODELS_CHEAP_FIRST,
          effort: EFFORT_PROFILES.low,
          abortSignal: controller.signal,
        });
      } catch (err) {
        if (controller.signal.aborted) throw err;
      }
    }

    if (!raw && process.env.GEMINI_API_KEY?.trim()) {
      raw = await generateGeminiChat({
        messages,
        systemInstruction,
        effort: EFFORT_PROFILES.low,
        abortSignal: controller.signal,
      });
    }

    if (!raw) return [];
    return parseCandidatePayload(raw);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic fallback when AI providers are unavailable: only surfaces
 * specific entities/terms mentioned in passing in the response that were NOT
 * covered as main headings/topics. Never falls back to generic templates.
 */
function buildFallbackCandidates(
  input: KnowledgeCardInput,
  analysis: ResponseAnalysis
): KnowledgeCardCandidate[] {
  const language: KnowledgeCardLanguage = input.language || "en";
  const subjectTokens = new Set(normalizeTokens(analysis.anchorSubject));
  const headingTokens = new Set(analysis.coveredHeadings.flatMap((h) => normalizeTokens(h)));
  const candidates: KnowledgeCardCandidate[] = [];

  for (const entity of analysis.entities) {
    const tokens = normalizeTokens(entity);
    if (tokens.length === 0) continue;
    // Skip the main subject itself and any entity already used as a section heading
    if (tokens.every((t) => subjectTokens.has(t))) continue;
    if (tokens.some((t) => headingTokens.has(t))) continue;

    // Only pick entities that appear briefly (mentioned in passing, not deeply explained)
    const escaped = entity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const mentions = (input.answer.match(new RegExp(`\\b${escaped}\\b`, "gi")) || []).length;
    if (mentions !== 1) continue;

    const queryByLang: Record<KnowledgeCardLanguage, string> = {
      en: `How does ${entity} relate to ${analysis.anchorSubject}?`,
      hinglish: `${analysis.anchorSubject} ke context mein ${entity} kaise kaam karta hai?`,
      hi: `${analysis.anchorSubject} के संदर्भ में ${entity} की क्या भूमिका है?`,
    };
    const descByLang: Record<KnowledgeCardLanguage, string> = {
      en: `Explore ${entity} in the context of ${analysis.anchorSubject}.`,
      hinglish: `${analysis.anchorSubject} ke saath ${entity} ko detail mein samjhein.`,
      hi: `${analysis.anchorSubject} के साथ ${entity} को विस्तार से समझें।`,
    };

    candidates.push({
      title: entity,
      description: descByLang[language],
      query: queryByLang[language],
      connection: `Mentioned briefly in the ${analysis.anchorSubject} explanation.`,
      gapType: "entity_deep_dive",
      concepts: tokens,
    });
    if (candidates.length >= 3) break;
  }

  return candidates;
}

/**
 * Step 5 & 6: Score a candidate on semantic relevance, contextual continuity,
 * educational value, and novelty; reject generic, repeated, unrelated, and
 * keyword-only candidates.
 */
export function scoreKnowledgeCardCandidate(
  candidate: KnowledgeCardCandidate,
  analysis: ResponseAnalysis,
  input: KnowledgeCardInput
): CandidateScoreBreakdown {
  const title = candidate.title.trim();
  const query = candidate.query.trim();
  const description = candidate.description.trim();

  if (title.length < 3 || query.length < 8) {
    return {
      semanticRelevance: 0,
      contextualContinuity: 0,
      educationalValue: 0,
      novelty: 0,
      totalScore: 0,
      rejectedReason: "invalid_format",
    };
  }

  // 1. Reject generic filler templates
  if (GENERIC_CARD_PATTERNS.some((pattern) => pattern.test(title) || pattern.test(query))) {
    return {
      semanticRelevance: 0,
      contextualContinuity: 0,
      educationalValue: 0,
      novelty: 0,
      totalScore: 0,
      rejectedReason: "generic_template",
    };
  }

  const subjectTokens = new Set(normalizeTokens(analysis.anchorSubject));
  const titleTokens = normalizeTokens(title);
  const queryTokens = normalizeTokens(query);
  const candidateTokens = [...new Set([...titleTokens, ...queryTokens])];
  // Extension tokens = candidate title tokens excluding the anchor subject itself and stopwords
  const extensionTokens = contentTokens(title).filter((t) => !subjectTokens.has(t));
  const candidateConcepts = (candidate.concepts || []).flatMap((c) => contentTokens(c));
  const allExtensionTokens = [...new Set([...extensionTokens, ...candidateConcepts])].filter(
    (t) => !subjectTokens.has(t)
  );

  // 2. Check for repeated concepts already covered in headings or response body
  for (const heading of analysis.coveredHeadings) {
    const headingExt = contentTokens(heading).filter((t) => !subjectTokens.has(t));
    if (headingExt.length > 0 && extensionTokens.length > 0) {
      const overlap = jaccardOverlap(extensionTokens, headingExt);
      if (overlap >= 0.5) {
        return {
          semanticRelevance: 0.4,
          contextualContinuity: 0.3,
          educationalValue: 0.2,
          novelty: 0.1,
          totalScore: 0.2,
          rejectedReason: "repeated_heading_concept",
        };
      }
    }
  }

  // Check if the candidate's core extension terms are already heavily covered in the answer
  const answerLower = input.answer.toLowerCase();
  const questionTokens = new Set(contentTokens(input.question).filter((t) => !subjectTokens.has(t)));
  const coveredSet = new Set(analysis.coveredConcepts.flatMap((c) => normalizeTokens(c)));

  let repeatedExtensionHits = 0;
  let strongAnswerMentions = 0;
  for (const token of extensionTokens) {
    if (questionTokens.has(token)) {
      repeatedExtensionHits += 1;
      continue;
    }
    if (coveredSet.has(token)) {
      const matches = (answerLower.match(new RegExp(`\\b${token}\\b`, "g")) || []).length;
      if (matches >= 2) strongAnswerMentions += 1;
    }
  }

  const extensionCount = Math.max(1, extensionTokens.length);
  const repetitionRatio = (repeatedExtensionHits + strongAnswerMentions) / extensionCount;
  const novelty = Math.max(0, 1 - repetitionRatio * 0.85);

  if (novelty < MIN_NOVELTY) {
    return {
      semanticRelevance: 0.5,
      contextualContinuity: 0.4,
      educationalValue: 0.3,
      novelty,
      totalScore: 0.35,
      rejectedReason: "repeated_concept",
    };
  }

  // 3. Semantic relevance & keyword-only match detection
  const domainTokens = new Set([
    ...subjectTokens,
    ...analysis.entities.flatMap((e) => normalizeTokens(e)),
    ...contentTokens(input.subjectTitle || ""),
    ...contentTokens(analysis.resolvedQuestion),
  ]);

  const specificDomainMatches = candidateTokens.filter(
    (t) => domainTokens.has(t) && !GENERIC_DOMAIN_WORDS.has(t)
  );
  const genericOnlyMatches = candidateTokens.filter(
    (t) => domainTokens.has(t) && GENERIC_DOMAIN_WORDS.has(t)
  );

  const hasSubjectInTitleOrQuery =
    subjectTokens.size > 0 && [...subjectTokens].some((t) => candidateTokens.includes(t));
  const connectionText = `${candidate.connection || ""} ${description}`.toLowerCase();
  const connectionGrounded =
    [...subjectTokens].some((t) => connectionText.includes(t)) ||
    analysis.entities.some((e) => connectionText.includes(e.toLowerCase()));

  // Reject if there is no specific domain grounding (either completely unrelated or keyword-only match)
  if (specificDomainMatches.length === 0 && !connectionGrounded) {
    return {
      semanticRelevance: genericOnlyMatches.length > 0 ? 0.2 : 0.05,
      contextualContinuity: 0.1,
      educationalValue: 0.3,
      novelty,
      totalScore: 0.15,
      rejectedReason: genericOnlyMatches.length > 0 ? "keyword_only_match" : "unrelated_topic",
    };
  }

  const semanticRelevance = Math.min(
    1,
    0.45 +
      (hasSubjectInTitleOrQuery ? 0.25 : 0) +
      Math.min(0.2, specificDomainMatches.length * 0.1) +
      (connectionGrounded ? 0.1 : 0)
  );

  // 4. Contextual continuity
  const continuitySignals =
    (hasSubjectInTitleOrQuery ? 0.35 : 0.15) +
    (connectionGrounded ? 0.35 : 0.1) +
    (query.endsWith("?") || query.length >= 18 ? 0.2 : 0.05) +
    (analysis.isFollowUp && hasSubjectInTitleOrQuery ? 0.1 : 0.05);
  const contextualContinuity = Math.min(1, continuitySignals);

  // 5. Educational value
  const wordCount = title.split(/\s+/).filter(Boolean).length;
  const conciseTitleBonus = wordCount >= 2 && wordCount <= 8 ? 0.35 : 0.15;
  const specificityBonus = allExtensionTokens.length >= 1 ? 0.35 : 0.1;
  const descriptionBonus = description.length >= 18 ? 0.3 : 0.15;
  const educationalValue = Math.min(1, conciseTitleBonus + specificityBonus + descriptionBonus);

  const totalScore =
    semanticRelevance * 0.3 +
    contextualContinuity * 0.25 +
    educationalValue * 0.2 +
    novelty * 0.25;

  if (semanticRelevance < MIN_SEMANTIC_RELEVANCE || totalScore < MIN_TOTAL_SCORE) {
    return {
      semanticRelevance,
      contextualContinuity,
      educationalValue,
      novelty,
      totalScore,
      rejectedReason: "below_threshold",
    };
  }

  return {
    semanticRelevance,
    contextualContinuity,
    educationalValue,
    novelty,
    totalScore,
  };
}

/**
 * Score, filter, deduplicate, and select up to 3 contextual knowledge cards.
 * Returns fewer than 3 if fewer genuine, non-repetitive extensions exist.
 */
export function scoreAndSelectKnowledgeCards(
  candidates: KnowledgeCardCandidate[],
  analysis: ResponseAnalysis,
  input: KnowledgeCardInput
): ScoredKnowledgeCard[] {
  const scored = candidates
    .map((candidate) => ({
      candidate,
      scores: scoreKnowledgeCardCandidate(candidate, analysis, input),
    }))
    .filter((item) => !item.scores.rejectedReason)
    .sort((a, b) => b.scores.totalScore - a.scores.totalScore);

  const selected: ScoredKnowledgeCard[] = [];
  const subjectTokens = new Set(normalizeTokens(analysis.anchorSubject));

  for (const { candidate, scores } of scored) {
    const extTokens = contentTokens(candidate.title).filter((t) => !subjectTokens.has(t));
    const isDuplicate = selected.some((existing) => {
      const existingExt = contentTokens(existing.title).filter((t) => !subjectTokens.has(t));
      if (existing.title.toLowerCase() === candidate.title.toLowerCase()) return true;
      return extTokens.length > 0 && existingExt.length > 0 && jaccardOverlap(extTokens, existingExt) >= 0.5;
    });
    if (isDuplicate) continue;

    selected.push({
      id: `kc-${selected.length + 1}`,
      title: candidate.title.trim(),
      description: candidate.description.trim(),
      query: candidate.query.trim(),
      scores,
    });
    if (selected.length >= 3) break;
  }

  return selected;
}

/**
 * Generate up to 3 intelligent, contextual knowledge cards for a completed
 * tutor response. Returns fewer than 3 rather than padding with unrelated or
 * generic cards.
 */
export async function generateKnowledgeCards(
  input: KnowledgeCardInput,
  options: KnowledgeCardOptions = {}
): Promise<KnowledgeCard[]> {
  if (!input.question?.trim() || !input.answer?.trim()) return [];

  const analysis = analyzeQuestionAndResponse(input);
  let candidates: KnowledgeCardCandidate[] = [];

  if (options.generateCandidates) {
    candidates = await options.generateCandidates(input, analysis);
  } else {
    candidates = await generateCandidatesWithAI(
      input,
      analysis,
      options.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS
    );
    if (candidates.length === 0) {
      candidates = buildFallbackCandidates(input, analysis);
    }
  }

  const selected = scoreAndSelectKnowledgeCards(candidates, analysis, input);
  return selected.map(({ id, title, description, query }) => ({
    id,
    title,
    description,
    query,
  }));
}
