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
  hasLocalEvidence: boolean
): string[] {
  if (sourcesCount > 0) {
    return getUnsupportedSentences(body, sourcesCount).filter((sentence) =>
      NUMERICAL_CLAIM_PATTERN.test(sentence)
    );
  }
  if (hasLocalEvidence) return [];
  return body
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 30 && NUMERICAL_CLAIM_PATTERN.test(sentence));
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

function findUngroundedTaggedSentences(
  body: string,
  evidenceCorpus: string,
  hasAnyEvidence: boolean
): string[] {
  if (!hasAnyEvidence) {
    return body
      .split(/\n+|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => /\[Verified Fact\]/i.test(s));
  }

  const flagged: string[] = [];
  for (const rawLine of body.split(/\n+|(?<=[.!?])\s+/)) {
    const sentence = rawLine.trim();
    if (!sentence) continue;
    const hasTagOrCitation = /\[Verified Fact\]/i.test(sentence) || /\[\d+\]/.test(sentence);
    if (!hasTagOrCitation) continue;

    const figures = sentence.match(SPECIFIC_FIGURE_EXTRACT) ?? [];
    if (figures.length === 0) continue;

    const missingFigure = figures.some((fig) => {
      const cleaned = fig.replace(/,/g, "").trim();
      const match = cleaned.match(/(\d+(?:\.\d+)?)\s*(nm|%|crore|lakh|million|billion|trillion|gpus?)?/i);
      if (!match) return false;
      const num = match[1];
      const unit = match[2]?.toLowerCase();
      const escapedNum = num.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (unit) {
        const escapedUnit = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return !new RegExp(`\\b${escapedNum}\\s*${escapedUnit}\\b`, "i").test(evidenceCorpus);
      }
      return !new RegExp(`\\b${escapedNum}\\b`).test(evidenceCorpus);
    });
    if (missingFigure) {
      flagged.push(sentence);
    }
  }
  return flagged;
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
      const unsupportedNumerical = extractNumericalClaimsWithoutEvidence(
        body,
        sourceCount,
        hasLocalEvidence
      );
      const evidenceCorpus = buildEvidenceCorpus(envelope, context);
      const ungroundedTagged = findUngroundedTaggedSentences(
        body,
        evidenceCorpus,
        sourceCount > 0 || hasLocalEvidence
      );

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

      if (unsupportedNumerical.length > 0 && (sourceCount > 0 || context.degraded)) {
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
