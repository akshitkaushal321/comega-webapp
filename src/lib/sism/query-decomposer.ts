/**
 * SISM · Deterministic Query Analyzer & Multi-Entity Decomposer
 *
 * Zero-LLM hot-path classifier and clause/entity splitter:
 * - Classifies queries into SIMPLE_EXPLAINER, SYLLABUS_LOOKUP, FACT_CHECK, or
 *   DEEP_COMPARATIVE_ANALYSIS.
 * - Splits multi-entity / multi-clause prompts into 2–4 focused parallel
 *   sub-queries with entity anchors and current-year freshness signals.
 */

import type { SISMDecomposedSubQuery, SISMIntent, SISMRouteClass } from "../../types/sism.ts";

const FACT_CHECK_PATTERN =
  /\b(fact[- ]?check|rumor|rumour|is it true|did\s+.+\s+really|verify|hoax|myth|debunk|misinformation|actually happened)\b/i;

const SYLLABUS_PATTERN =
  /\b(syllabus|chapter|lecture|module|from my notes|in my notes|my notes|course notes|textbook|exam|past paper|page \d+)\b/i;

const DEEP_COMPARATIVE_PATTERN =
  /\b(vs\.?|versus|compare|comparison|benchmark|outlay|deployment|deployed|announced|roadmap|specs?|specifications?|bottleneck|strategic|trade-?offs?|across)\b/i;

const TIME_ANCHOR_PATTERN =
  /\b(latest|current|currently|recent|today|202[4-9]|203\d|deployment|deployed|outlay|roadmap|mission|fab|update)\b/i;

const STOP_ENTITIES = new Set([
  "What", "How", "Why", "When", "Where", "Who", "Which", "Explain", "Compare",
  "Analyze", "Analyse", "Verify", "Check", "Describe", "List", "Give", "Tell",
  "The", "And", "For", "With", "From", "Into", "About", "Between", "Versus",
  "Mission", "Report", "Notes", "Chapter", "Fact", "Check",
]);

/**
 * Extracts distinct named entities, multi-word capitalized phrases, and
 * technical acronyms (e.g. `IndiaAI Mission`, `C-DAC Pune`, `Semicon 2.0`, `CUDA`, `GPU`).
 */
export function extractEntitiesFromQuery(question: string): string[] {
  const found: string[] = [];
  const pushEntity = (raw: string) => {
    const cleaned = raw.trim().replace(/^[,.;:!?]+|[,.;:!?]+$/g, "");
    if (cleaned.length < 2) return;
    if (STOP_ENTITIES.has(cleaned)) return;
    if (!found.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
      found.push(cleaned);
    }
  };

  // Multi-word capitalized / versioned / hyphenated entity phrases
  const phraseMatches =
    question.match(/\b(?:[A-Z][A-Za-z0-9-]*|[A-Z]{2,})(?:\s+(?:[A-Z][A-Za-z0-9-]*|\d+(?:\.\d+)?|AI|GPU|CPU)){0,3}/g) ?? [];
  for (const phrase of phraseMatches) {
    // Strip leading question words if accidentally captured
    const words = phrase.split(/\s+/);
    while (words.length > 0 && STOP_ENTITIES.has(words[0])) {
      words.shift();
    }
    if (words.length > 0) {
      pushEntity(words.join(" "));
    }
  }

  // Also capture explicit acronyms if not already part of a phrase
  const acronyms = question.match(/\b[A-Z]{2,}[A-Z0-9-]*\b/g) ?? [];
  for (const acr of acronyms) {
    if (!found.some((e) => e.toLowerCase().includes(acr.toLowerCase()))) {
      pushEntity(acr);
    }
  }

  return found.slice(0, 6);
}

/**
 * Deterministic 4-way route classifier for SISM queries.
 */
export function classifyQueryRoute(params: {
  question: string;
  intent: SISMIntent;
  subjectTitle?: string;
  entities: string[];
}): SISMRouteClass {
  const { question, intent, subjectTitle, entities } = params;

  if (FACT_CHECK_PATTERN.test(question)) {
    return "FACT_CHECK";
  }

  const clauseSeparators = (question.match(/\b(vs\.?|versus|and|compare)\b|[,;+]/gi) ?? []).length;
  if (
    intent === "comparison" ||
    entities.length >= 2 ||
    (DEEP_COMPARATIVE_PATTERN.test(question) && (entities.length >= 1 || clauseSeparators >= 1))
  ) {
    return "DEEP_COMPARATIVE_ANALYSIS";
  }

  const hasExactAcronym = /\b[A-Z]{2,}[A-Z0-9-]*\b/.test(question);
  if (
    SYLLABUS_PATTERN.test(question) ||
    (Boolean(subjectTitle && subjectTitle !== "Chat only") && (hasExactAcronym || intent === "exam_prep"))
  ) {
    return "SYLLABUS_LOOKUP";
  }

  return "SIMPLE_EXPLAINER";
}

/**
 * Splits multi-entity or multi-clause prompts into 2–4 focused parallel sub-queries.
 * Single-entity prompts return 1 focused query.
 */
export function decomposeQuery(params: {
  question: string;
  intent: SISMIntent;
  keyphrases: string[];
  subjectTitle?: string;
  now?: Date;
}): {
  routeClass: SISMRouteClass;
  entities: string[];
  subQueries: SISMDecomposedSubQuery[];
  isMultiEntity: boolean;
} {
  const { question, intent, keyphrases, subjectTitle, now = new Date() } = params;
  const entities = extractEntitiesFromQuery(question);
  const routeClass = classifyQueryRoute({ question, intent, subjectTitle, entities });
  const year = String(now.getUTCFullYear());
  const needsYearAnchor = TIME_ANCHOR_PATTERN.test(question) || routeClass === "DEEP_COMPARATIVE_ANALYSIS";

  // Split clauses on comparison/conjunction boundaries to capture entity-specific qualifiers
  const clauses = question
    .split(/\s*(?:\bvs\.?\b|\bversus\b|[,;+]|(?:\band\b(?=\s+[A-Z])))\s*/i)
    .map((c) => c.trim())
    .filter((c) => c.length >= 3);

  const subQueries: SISMDecomposedSubQuery[] = [];
  const seenQueries = new Set<string>();

  if (entities.length >= 2 || clauses.length >= 2) {
    const targets = entities.length >= 2 ? entities.slice(0, 4) : clauses.slice(0, 4);
    for (const target of targets) {
      const matchingClause = clauses.find((c) => c.toLowerCase().includes(target.toLowerCase()));
      const contextTerms = keyphrases
        .filter((kp) => !target.toLowerCase().includes(kp.toLowerCase()))
        .slice(0, 2);

      let subQ = matchingClause && matchingClause.length <= 90
        ? matchingClause
        : [target, ...contextTerms].join(" ");

      if (needsYearAnchor && !subQ.includes(year)) {
        subQ = `${subQ} ${year}`;
      }

      const norm = subQ.toLowerCase().replace(/\s+/g, " ").trim();
      if (!seenQueries.has(norm)) {
        seenQueries.add(norm);
        subQueries.push({
          entity: target,
          query: subQ.trim(),
          anchorTerms: [
            ...new Set([
              ...target.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2),
              ...contextTerms.map((t) => t.toLowerCase()),
            ]),
          ],
        });
      }
    }
  }

  if (subQueries.length === 0) {
    const baseQuery =
      needsYearAnchor && !question.includes(year) ? `${question.trim()} ${year}` : question.trim();
    subQueries.push({
      entity: entities[0] || keyphrases[0] || question.trim().slice(0, 40),
      query: baseQuery,
      anchorTerms: keyphrases.slice(0, 5).map((k) => k.toLowerCase()),
    });
  }

  return {
    routeClass,
    entities,
    subQueries: subQueries.slice(0, 4),
    isMultiEntity: subQueries.length >= 2,
  };
}
