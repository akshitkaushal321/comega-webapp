/**
 * SISM · Image Retrieval Permission
 *
 * Decides whether a turn has real visual value, and which exact entities to match.
 * This module never fetches or ranks images — that stays in image-search.ts.
 * All decisions are deterministic and side-effect free.
 */

import type { ImageIntent, ImagePermission } from "@/types/sism";
import { extractKeyphrases } from "../ai/nlp.ts";
import { isVisuallyRelevant } from "./visual-relevance.ts";

export interface ImagePermissionInput {
  message: string;
  analysis: {
    intent?: string;
    requestKind?: string;
    isFollowUp?: boolean;
    followUpKind?: string;
    keyphrases?: string[];
    resolvedQuestion?: string;
  };
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}

const ALLOWED_INTENTS: ImageIntent[] = [
  "knowledge",
  "explanation",
  "research",
  "analysis",
  "comparison",
];

const ALLOWED_PATTERNS: Array<[ImageIntent, RegExp]> = [
  ["comparison", /\b(compare|comparison|versus|vs\.?|difference[s]? between|similarities between)\b/i],
  ["research", /\b(research|investigate|study|explore|find information on|look ?up|latest on|overview of)\b/i],
  ["analysis", /\b(analyse|analyze|analysis|evaluate|examine|assess|break ?down|critique)\b/i],
  [
    "explanation",
    /\b(explain|describe|how does|how do|why does|why do|mechanism|understand|walkthrough|worked example|diagram of|kaise|kyun|kya|samjhao|samajhao|batao)\b|कैसे|क्यों|क्या|समझाओ/i,
  ],
  ["knowledge", /\b(what is|what are|define|definition|meaning|who is|basics?|fundamentals|facts? about|information on|tell me about)\b/i],
];

const BLOCKED_PATTERNS: Array<[ImageIntent, RegExp]> = [
  ["conversational", /^(hi|hello|hey|yo|namaste|good (morning|afternoon|evening)|thanks|thank you|bye|ok|okay|cool|nice|great|accha|achha|acha)\b|\b(i am|i'm|my name is|aisi baat|feeling|lonely|stressed|tired|excited)\b/i],
  ["problem_solving", /\b(solve|solution|fix|troubleshoot|debug|repair|error|issue|what'?s wrong|why is my)\b/i],
  ["creation", /\b(write|create|generate|compose|draft|make (?:me )?(?:a|an)|design|build|develop|craft)\b/i],
  ["summarization", /\b(summarize|summarise|recap|tl;?dr|in short|brief summary|key points)\b/i],
  ["coding", /\b(code|coding|python|javascript|typescript|java|script|function|program|snippet|implement)\b/i],
  ["planning", /\b(plan|planner|schedule|roadmap|timeline|itinerary|organize|organise|study plan)\b/i],
  ["advice", /\b(should i|recommend|recommendation|suggest|advice|which should|what should i|best option)\b/i],
  ["transformation", /\b(translate|convert|rewrite|paraphrase|rephrase|simplify|make it shorter|change into)\b/i],
];

const VISUAL_REQUEST_RE =
  /\b(image|images|picture|photos?|diagram|diagrams|visual|visuals|illustration|screenshot|screen capture|chart|graph|plot|map|show me|what does .{1,60} look like)\b/i;

const ENTITY_STOPWORDS = new Set([
  "about", "after", "analyse", "analyze", "answer", "basics", "best", "build", "compare",
  "comparison", "create", "define", "describe", "difference", "differences", "explain",
  "explaination", "find", "generate", "give", "how", "information", "latest", "learn",
  "make", "mean", "meaning", "more", "research", "show", "similarities", "solve", "study",
  "tell", "understand", "what", "which", "why", "with", "write", "your", "photo", "picture",
  "image", "images", "diagram", "visual", "visuals", "please", "something", "about",
  "interesting", "thing", "things", "stuff", "some", "me", "one", "two", "show",
  "code", "coding", "program", "script",
]);

function collectIntents(message: string, analysis: ImagePermissionInput["analysis"]): ImageIntent[] {
  const intents = new Set<ImageIntent>();
  const hasExplicitAllowedPattern = ALLOWED_PATTERNS.some(([, pattern]) => pattern.test(message));
  // A fallback "conversation" classification is not a hard block when the
  // message itself carries an explicit knowledge/explanation trigger.
  if (analysis.requestKind === "conversation" && !hasExplicitAllowedPattern) {
    intents.add("conversational");
  }
  if (analysis.isFollowUp) intents.add("follow_up");
  if (analysis.followUpKind && analysis.followUpKind !== "new" && analysis.followUpKind !== "reference") {
    intents.add("follow_up");
  }

  for (const [intent, pattern] of ALLOWED_PATTERNS) {
    if (pattern.test(message)) intents.add(intent);
  }
  for (const [intent, pattern] of BLOCKED_PATTERNS) {
    if (pattern.test(message)) intents.add(intent);
  }

  // Contract-based fallbacks for requests phrased without the trigger words.
  if (analysis.intent === "comparison") intents.add("comparison");
  if (analysis.intent === "definition" || analysis.intent === "current_info") intents.add("knowledge");
  if (analysis.intent === "causal") intents.add("explanation");

  if (intents.size === 0) intents.add("other");
  return [...intents];
}

const SHORT_SUBJECT_TOKENS = new Set(["x", "ai", "ml", "3d", "cv", "nlp"]);

const COMPARISON_SUBJECT_RE =
  /\bcompare\s+(.+?)\s+(?:and|versus|vs\.?)\s+(.+?)(?:\s+with\s+|[?.,]|$)/i;
const SUBJECT_RE =
  /\b(?:what is|what are|define|definition of|who is|who was|explain|describe|research|investigate|analyse|analyze|tell me about|about|overview of|basics of|fundamentals of)\s+(.+?)(?:[?.,]|$)/i;

const PROCESS_SUBJECT_RE =
  /\b(how does|why does|why do|how do|why is|how is|how can|why can|how did|how did|how would|why did)\s+(.+?)(?:\?|[.]|$)/i;

function cleanSubject(raw: string): string {
  return raw
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/\s+(in simple (?:words|terms)|for beginners|with examples?|please|simply|briefly)$/i, "")
    .trim()
    .slice(0, 80);
}

/** "why does photosynthesis happen" → "photosynthesis" (drop the trailing verb). */
function stripTrailingProcessVerb(raw: string): string {
  return raw
    .replace(
      /\s+(happens|happen|work|works|function|functions|operate|operates|operational|form|forms|occur|occurs|mean|means|being|are|is|does|do|did|having|has)\b/i,
      ""
    )
    .trim();
}

function subjectPhrases(text: string): string[] {
  const comparison = text.match(COMPARISON_SUBJECT_RE);
  if (comparison) return [cleanSubject(comparison[1]), cleanSubject(comparison[2])].filter(Boolean);
  const process = text.match(PROCESS_SUBJECT_RE);
  if (process) {
    const subject = stripTrailingProcessVerb(cleanSubject(process[1]));
    return subject ? [subject] : [];
  }
  const subject = text.match(SUBJECT_RE);
  return subject ? [cleanSubject(subject[1])].filter(Boolean) : [];
}

function tokens(entity: string): string[] {
  return entity
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(
      (token) =>
        (token.length >= 2 || SHORT_SUBJECT_TOKENS.has(token)) && !ENTITY_STOPWORDS.has(token)
    );
}

function extractEntities(input: ImagePermissionInput): string[] {
  const text = input.message;
  const found: string[] = [];

  // The question's own subject is the primary source — no fixed entity list.
  const parsedSubjects = subjectPhrases(text);
  if (/\bcompare\b/i.test(text) && parsedSubjects.length > 1) return parsedSubjects.slice(0, 2);
  found.push(...parsedSubjects);

  const properNouns = text.match(/\b[A-Z][A-Za-z0-9]*(?:\s+[A-Z][A-Za-z0-9]*)*\b/g) || [];
  const modelNumbers = text.match(/\b[A-Za-z]{2,}\s+\d{2,5}[A-Za-z]?\b/g) || [];
  found.push(...properNouns, ...modelNumbers);

  const keyphrases = (input.analysis.keyphrases || [])
    .filter((phrase) => !ENTITY_STOPWORDS.has(phrase.toLowerCase()))
    .slice(0, 3);
  if (keyphrases.length >= 2) found.push(keyphrases.join(" "));
  else found.push(...keyphrases);

  // Conversation context may carry the subject when the turn itself is terse.
  if (found.length === 0 && input.history?.length) {
    const prior = [...input.history].reverse().find((turn) => turn.role === "user");
    if (prior) {
      found.push(...extractKeyphrases(prior.content).slice(0, 3));
    }
  }

  const candidates = found
    .map((entity) => entity.trim())
    .filter(Boolean)
    .map((entity) => ({ entity, key: entity.toLowerCase() }))
    .filter(({ key }) => {
      const parts = key.split(/\s+/);
      return (
        !ENTITY_STOPWORDS.has(key) &&
        !ENTITY_STOPWORDS.has(parts[0]) &&
        parts.some((token) => !ENTITY_STOPWORDS.has(token))
      );
    });
  const keys = candidates.map((candidate) => candidate.key);
  const seen = new Set<string>();
  return candidates
    .filter(({ key }) => {
      if (seen.has(key)) return false;
      // "RTX" alone is not a precise subject when "RTX 5090" was requested.
      if (keys.some((other) => other !== key && other.includes(key))) return false;
      seen.add(key);
      return true;
    })
    .map((candidate) => candidate.entity)
    .slice(0, 6);
}

const CHART_RE = /\b(chart|graph|plot|statistics|stats|trend|data|growth|percentage|distribution|timeline)\b/i;
const TECHNICAL_RE = /\b(schematic|circuit|blueprint|technical|engineering|component|specification|architecture|layout)\b/i;
const PRODUCT_RE = /\b(product|model|specifications?|review|buy|price|version|series|gpu|phone|laptop|camera|vehicle|car|console|headphones?)\b/i;
const DIAGRAM_RE = /\b(diagram|how does|how do|process|cycle|mechanism|structure|workflow|steps?|flow|work|works|working|operation|lifecycle)\b/i;
const REAL_WORLD_RE =
  /\b(photograph|photo|picture|look like|appearance|landmark|building|city|country|animal|plant|person|people|historical|monument|company|headquarters|rocket|spacecraft|vehicle|organization)\b/i;
const SCREENSHOT_RE = /\b(screenshot|screen capture|app interface|website interface|UI mockup|webpage mockup)\b/i;

/** Choose a representation from the meaning of the request, not from entity names. */
function visualKindFor(
  message: string,
  intents: ImageIntent[],
  entities: string[]
): ImagePermission["visualKind"] {
  if (CHART_RE.test(message)) return "chart";
  if (SCREENSHOT_RE.test(message)) return "screenshot";
  if (TECHNICAL_RE.test(message)) return "technical";
  if (PRODUCT_RE.test(message) || (intents.includes("comparison") && /\b[A-Z]{1,6}\s?\d{2,5}\b/i.test(message))) return "product";
  if (DIAGRAM_RE.test(message)) return "diagram";
  if (REAL_WORLD_RE.test(message)) return "photograph";
  // Researching a named real-world entity is usually best served by real imagery.
  if (intents.includes("research") && entities.some((entity) => /^[A-Z]/.test(entity))) {
    return "photograph";
  }
  return "illustration";
}

/**
 * Decide whether this turn may request images. A useful visual or explicit
 * request is required; greetings/reactions and unrelated tasks remain blocked.
 */
export function classifyImagePermission(input: ImagePermissionInput): ImagePermission {
  const message = input.message.trim();
  const intents = collectIntents(message, input.analysis);
  const allowed = intents.filter((intent) => ALLOWED_INTENTS.includes(intent));
  const blocked = intents.filter((intent) => !ALLOWED_INTENTS.includes(intent) && intent !== "other");
  const explicitVisual = VISUAL_REQUEST_RE.test(message);
  const entities = extractEntities(input);
  const entityGroups = entities.map(tokens).filter((group) => group.length > 0);
  const primary = intents[0];
  const visualKind = visualKindFor(message, intents, entities);
  // One visual is enough for a single subject; comparisons may use one per side.
  const suggestedCount: 1 | 2 = intents.includes("comparison") && entityGroups.length > 1 ? 2 : 1;

  // Greetings/reactions and follow-ups are hard blocks; an explicit visual
  // request is the only override. Other blocked tasks (coding, planning, etc.)
  // do not cancel an allowed primary or secondary intent in the same message.
  // A blocked task stated as the leading verb is primary, even if a later
  // noun incidentally matches an allowed category ("Plan a study schedule").
  const leadingBlockedTask =
    /^(please\s+)?(write|create|generate|compose|draft|summarize|summarise|solve|fix|plan|schedule|translate|convert|rewrite|paraphrase|implement|code|debug|should i|recommend|suggest|make me a)\b/i.test(
      message
    );
  const hardBlock =
    leadingBlockedTask ||
    blocked.some((intent) => intent === "conversational" || intent === "follow_up");
  if (hardBlock && !explicitVisual) {
    return {
      allowed: false,
      intents,
      primary,
      reason: `blocked:${blocked.join(",")}`,
      entities,
      entityGroups,
      visualKind,
      suggestedCount,
    };
  }

  // A substantive intent alone is not enough: only explicit visual requests,
  // visual topics, useful processes, or concrete product comparisons qualify.
  let allowedDecision = false;
  let reason = "no_allowed_intent";
  const visualValue = explicitVisual || isVisuallyRelevant({
    question: input.analysis.resolvedQuestion || message,
    requestKind: "research",
    intent: input.analysis.intent || "general",
  }) || (visualKind === "product" && intents.includes("comparison")) ||
    (allowed.length > 0 && /\b(how does|how do|how .* work|process|cycle|mechanism|structure|steps?)\b|कैसे|क्यों|समझाओ/i.test(message));
  if (allowed.length > 0 && visualValue) {
    allowedDecision = true;
    reason = `visually_relevant:${allowed.join(",")}`;
  } else if (explicitVisual && entities.length > 0) {
    allowedDecision = true;
    reason = "allowed:explicit_visual";
  } else if (blocked.length > 0) {
    reason = `blocked:${blocked.join(",")}`;
  } else if (allowed.length > 0) {
    reason = "no_visual_value";
  }

  return {
    allowed: allowedDecision,
    intents,
    primary,
    reason,
    entities,
    entityGroups,
    visualKind,
    suggestedCount,
  };
}
