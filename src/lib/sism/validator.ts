/**
 * SISM · Validator / Guardrails
 *
 * Deterministic strip-and-continue. No second LLM call. If a citation, chart
 * or resource block is invalid, remove just that piece and keep the answer.
 * Also runs deterministic sentence-level grounding via `getUnsupportedSentences`.
 */

import { parseChartSpec } from "../ai/chart-parser.ts";
import { getUnsupportedSentences } from "../ai/nlp.ts";
import type {
  SISMValidationGrounding,
  SISMViolation,
  ValidatorSystem,
} from "../../types/sism.ts";

const NUMERICAL_CLAIM_PATTERN =
  /\b\d+(?:\.\d+)?%|\b(?:19|20)\d{2}\b|\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?\s*(?:nm|mm|um|mw|gw|tf|million|billion|trillion|crore|lakh|percent|km|kg|mg|hz|ghz|mb|gb|tb|ms)\b|(?:₹|\$|€|£)\s*\d+(?:\.\d+)?/i;

const SPECIFIC_FIGURE_EXTRACT =
  /(?:₹|\$|€|£)\s*\d+(?:,\d{3})*(?:\.\d+)?|\b\d+(?:,\d{3})*(?:\.\d+)?\s*(?:nm|%|crore|lakh|million|billion|trillion|gpus?)\b|\b\d{1,3}(?:,\d{3})+\b/gi;

function extractNumericalClaimsWithoutEvidence(
  body: string,
  sourcesCount: number,
  hasLocalEvidence: boolean,
  evidenceCorpus: string
): string[] {
  const numericalSentences = body
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 30 && NUMERICAL_CLAIM_PATTERN.test(sentence));

  if (sourcesCount > 0) {
    return getUnsupportedSentences(body, sourcesCount).filter((sentence) =>
      NUMERICAL_CLAIM_PATTERN.test(sentence)
    );
  }

  // Local-only evidence: uploaded documents are valid evidence, so verify the
  // numerical claims against the retrieved local chunks instead of bypassing.
  if (hasLocalEvidence) {
    const unsupported = numericalSentences.filter((sentence) => {
      const figures = sentence.match(SPECIFIC_FIGURE_EXTRACT) ?? [];
      return figures.length > 0 && figures.some((fig) => !figureExistsInText(fig, evidenceCorpus));
    });
    return unsupported;
  }

  return numericalSentences;
}

function buildEvidenceCorpus(
  envelope: Parameters<ValidatorSystem["validate"]>[0],
  context: Parameters<ValidatorSystem["validate"]>[1]
): string {
  return [
    context.subjectExcerpt || "",
    ...(envelope.citations ?? []).map((c) => `${c.documentTitle} ${c.quote}`),
    ...(envelope.sources ?? []).map((s) => `${s.title} ${s.snippet}`),
  ]
    .join(" ")
    .toLowerCase()
    .replace(/,/g, "");
}

function figureExistsInText(fig: string, text: string): boolean {
  const cleaned = fig.replace(/,/g, "").trim();
  const match = cleaned.match(
    /(\d+(?:\.\d+)?)\s*(nm|%|crore|lakh|million|billion|trillion|gpus?)?/i
  );
  if (!match) return true;
  const num = match[1];
  const unit = match[2]?.toLowerCase();
  const escapedNum = num.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (unit) {
    const escapedUnit = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escapedNum}\\s*${escapedUnit}\\b`, "i").test(text);
  }
  return new RegExp(`\\b${escapedNum}\\b`).test(text);
}

function buildSourceTextMap(
  sources: NonNullable<Parameters<ValidatorSystem["validate"]>[0]["sources"]>
): Map<number, string> {
  const map = new Map<number, string>();
  sources.forEach((source, index) => {
    const id = typeof source.id === "number" ? source.id : index + 1;
    map.set(id, `${source.title} ${source.snippet}`.toLowerCase().replace(/,/g, ""));
  });
  return map;
}

const CLAIM_STOPWORDS = new Set(
  "that this with from have has had were been will would could should about into over under between after before during where when which while whose there their these those also only such more most some many very than then".split(
    " "
  )
);

function extractClaimTokens(sentence: string): string[] {
  const cleaned = sentence
    .replace(/\[(?:Verified Fact|Estimate|Unverified|\d+)\]/gi, " ")
    .toLowerCase();
  const tokens = cleaned.match(/[a-z0-9][a-z0-9._-]{2,}/g) ?? [];
  return [...new Set(tokens.filter((t) => !CLAIM_STOPWORDS.has(t) && (t.length >= 4 || /^\d+$/.test(t))))];
}

function claimTokenOverlap(tokens: string[], text: string): number {
  if (tokens.length === 0) return 1;
  const hits = tokens.filter((t) => text.includes(t)).length;
  return hits / tokens.length;
}

function verifyPerCitationSupport(
  body: string,
  sources: NonNullable<Parameters<ValidatorSystem["validate"]>[0]["sources"]>,
  evidenceCorpus: string,
  hasAnyEvidence: boolean
): {
  body: string;
  reanchored: Array<{ from: number; to: number }>;
  ungroundedTagged: string[];
} {
  if (!hasAnyEvidence) {
    const ungrounded = body
      .split(/\n+|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => /\[Verified Fact\]/i.test(s));
    return { body, reanchored: [], ungroundedTagged: ungrounded };
  }

  const sourceTextMap = buildSourceTextMap(sources);
  const reanchored: Array<{ from: number; to: number }> = [];
  const ungroundedTagged: string[] = [];

  const updatedBody = body
    .split(/(```[\s\S]*?```|`[^`\n]+`)/g)
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      let nextSegment = segment;

      for (const rawLine of segment.split(/\n+|(?<=[.!?])\s+/)) {
        const sentence = rawLine.trim();
        if (!sentence) continue;

        const citedIds = [...sentence.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
        const hasVerifiedTag = /\[Verified Fact\]/i.test(sentence);
        const figures = sentence.match(SPECIFIC_FIGURE_EXTRACT) ?? [];
        if (figures.length === 0) {
          // Non-numeric technical/factual claim: verify lexical support when tagged or cited
          if (hasVerifiedTag || citedIds.length > 0) {
            const claimTokens = extractClaimTokens(sentence);
            if (claimTokens.length >= 2) {
              if (citedIds.length > 0 && sourceTextMap.size > 0) {
                const citedCorpus = citedIds
                  .map((id) => sourceTextMap.get(id) ?? "")
                  .join(" ");
                if (claimTokenOverlap(claimTokens, citedCorpus) < 0.25) {
                  let bestId: number | null = null;
                  let bestScore = 0.49;
                  for (const [id, text] of sourceTextMap.entries()) {
                    if (citedIds.includes(id)) continue;
                    const score = claimTokenOverlap(claimTokens, text);
                    if (score > bestScore) {
                      bestScore = score;
                      bestId = id;
                    }
                  }
                  if (bestId !== null && citedIds.length === 1) {
                    const fromId = citedIds[0];
                    const fixedSentence = sentence.replace(
                      new RegExp(`\\[${fromId}\\]`, "g"),
                      `[${bestId}]`
                    );
                    nextSegment = nextSegment.replace(sentence, fixedSentence);
                    reanchored.push({ from: fromId, to: bestId });
                    continue;
                  }
                  if (claimTokenOverlap(claimTokens, evidenceCorpus) < 0.35) {
                    ungroundedTagged.push(sentence);
                  }
                }
              } else if (hasVerifiedTag && claimTokenOverlap(claimTokens, evidenceCorpus) < 0.35) {
                ungroundedTagged.push(sentence);
              }
            }
          }
          continue;
        }

        // 1) If the sentence cites [n], verify those specific source(s) actually contain the figures.
        if (citedIds.length > 0 && sourceTextMap.size > 0) {
          const citedCorpus = citedIds
            .map((id) => sourceTextMap.get(id) ?? "")
            .join(" ");
          const missingInCited = figures.filter((fig) => !figureExistsInText(fig, citedCorpus));

          if (missingInCited.length > 0) {
            // Check if a different retrieved source actually supports all figures in this sentence.
            const matchingSourceEntry = [...sourceTextMap.entries()].find(
              ([id, text]) =>
                !citedIds.includes(id) &&
                figures.every((fig) => figureExistsInText(fig, text))
            );

            if (matchingSourceEntry && citedIds.length === 1) {
              const [targetId] = matchingSourceEntry;
              const fromId = citedIds[0];
              const fixedSentence = sentence.replace(
                new RegExp(`\\[${fromId}\\]`, "g"),
                `[${targetId}]`
              );
              nextSegment = nextSegment.replace(sentence, fixedSentence);
              reanchored.push({ from: fromId, to: targetId });
              continue;
            }

            // Otherwise check whether the missing figure exists anywhere in evidenceCorpus.
            const missingEverywhere = missingInCited.some(
              (fig) => !figureExistsInText(fig, evidenceCorpus)
            );
            if (missingEverywhere) {
              ungroundedTagged.push(sentence);
            }
          }
          continue;
        }

        // 2) Sentence has [Verified Fact] (or specific figures with no citation) — verify against corpus.
        if (hasVerifiedTag || (sources.length > 0 && !/\[Unverified\]/i.test(sentence))) {
          const missingEverywhere = figures.some(
            (fig) => !figureExistsInText(fig, evidenceCorpus)
          );
          if (missingEverywhere && (hasVerifiedTag || citedIds.length > 0)) {
            ungroundedTagged.push(sentence);
          }
        }
      }

      return nextSegment;
    })
    .join("");

  return { body: updatedBody, reanchored, ungroundedTagged };
}

export function createValidatorSystem(): ValidatorSystem {
  return {
    validate(envelope, context) {
      const violations: SISMViolation[] = [];
      const sourceCount = envelope.sources?.length ?? 0;
      const hasLocalEvidence =
        (envelope.citations?.length ?? 0) > 0 || Boolean(context.subjectExcerpt?.trim());
      let body = envelope.body;

      body = body
        .split(/(```[\s\S]*?```|`[^`\n]+`)/g)
        .map((segment, index) => {
          // Odd indices are fenced code blocks or inline code — preserve verbatim
          // so array/list indexes like parts[0], parts[1], arr[2] are never stripped.
          if (index % 2 === 1) return segment;
          return segment.replace(/\[(\d+)\]/g, (marker, rawNumber: string) => {
            const number = Number(rawNumber);
            if (number >= 1 && number <= sourceCount) return marker;
            violations.push({
              kind: "citation",
              detail: `Removed unsupported citation ${marker}`,
              removed: [marker],
            });
            return "";
          });
        })
        .join("");

      body = body.replace(/```chart\s*([\s\S]*?)\s*```/g, (block, payload: string) => {
        if (parseChartSpec(payload)) return block;
        violations.push({
          kind: "chart",
          detail: "Removed an invalid chart block",
          removed: [block],
        });
        return "";
      });

      body = body.replace(/```resource\s*([\s\S]*?)\s*```/g, (block, payload: string) => {
        try {
          JSON.parse(payload);
          return block;
        } catch {
          violations.push({
            kind: "resource",
            detail: "Removed an invalid resource block",
            removed: [block],
          });
          return "";
        }
      });

      const unsupportedSentences = getUnsupportedSentences(body, sourceCount);
      const evidenceCorpus = buildEvidenceCorpus(envelope, context);
      const unsupportedNumerical = extractNumericalClaimsWithoutEvidence(
        body,
        sourceCount,
        hasLocalEvidence,
        evidenceCorpus
      );
      const perCitationCheck = verifyPerCitationSupport(
        body,
        envelope.sources ?? [],
        evidenceCorpus,
        sourceCount > 0 || hasLocalEvidence
      );
      body = perCitationCheck.body;
      const ungroundedTagged = sourceCount > 0
        ? perCitationCheck.ungroundedTagged
        : [...new Set([...perCitationCheck.ungroundedTagged, ...unsupportedNumerical])];

      if (perCitationCheck.reanchored.length > 0) {
        violations.push({
          kind: "citation",
          detail: `Re-anchored ${perCitationCheck.reanchored.length} misattributed citation(s) to matching source`,
          removed: perCitationCheck.reanchored.map((r) => `[${r.from}] -> [${r.to}]`),
        });
      }

      for (const badSentence of ungroundedTagged) {
        const downgraded = badSentence
          .replace(/\[Verified Fact\]/gi, "[Unverified]")
          .replace(/\[\d+\]/g, "")
          .replace(/\s{2,}/g, " ")
          .trim();
        const withTag = /\[Unverified\]/i.test(downgraded)
          ? downgraded
          : `[Unverified] ${downgraded}`;
        body = body.replace(badSentence, withTag);
      }

      if (ungroundedTagged.length > 0) {
        violations.push({
          kind: "citation",
          detail: `Downgraded ${ungroundedTagged.length} ungrounded [Verified Fact]/numerical claim(s) to [Unverified]`,
          removed: ungroundedTagged.slice(0, 3),
        });
      }

      const allTier3Sources =
        sourceCount > 0 &&
        (envelope.sources ?? []).every((s) => (s.authorityTier ?? 3) === 3);

      if (unsupportedNumerical.length > 0 && (sourceCount > 0 || context.degraded || hasLocalEvidence)) {
        violations.push({
          kind: "citation",
          detail: `Flagged ${unsupportedNumerical.length} unsupported numerical claim(s) lacking citation`,
          removed: unsupportedNumerical.slice(0, 3),
        });
      }
      if (allTier3Sources && NUMERICAL_CLAIM_PATTERN.test(body)) {
        violations.push({
          kind: "citation",
          detail: "Numerical claims rely solely on Tier-3 unverified web sources",
        });
      }

      const grounding: SISMValidationGrounding = {
        confidence:
          ungroundedTagged.length > 0 ||
          unsupportedNumerical.length > 0 ||
          allTier3Sources ||
          context.degraded === "knowledge_unavailable"
            ? "low"
            : unsupportedSentences.length > 2
              ? "medium"
              : "high",
        unsupportedCount: unsupportedSentences.length + ungroundedTagged.length,
        unsupportedSentences: [...ungroundedTagged, ...unsupportedSentences].slice(0, 5),
        numericalClaimsFlagged: unsupportedNumerical.length + ungroundedTagged.length,
      };

      let cleanBody = body.trim()
        ? body.trim()
        : "I couldn't format that answer cleanly. Please try again.";

      if (
        context.degraded &&
        unsupportedNumerical.length > 0 &&
        !/unverified|verify against/i.test(cleanBody)
      ) {
        cleanBody = `${cleanBody}\n\n_Note: Some figures above could not be verified against retrieved sources; please verify critical numbers._`;
      }

      return {
        ok: violations.length === 0,
        violations,
        grounding,
        ...(violations.length
          ? { sanitized: { ...envelope, body: cleanBody, grounding } }
          : {}),
      };
    },
  };
}
