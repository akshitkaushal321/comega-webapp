import type { SISMValidationGrounding } from "../../types/sism.ts";

/**
 * Post-generation evidence verification verdict derived strictly from the
 * deterministic validator's grounding result — never from source retrieval
 * alone.
 *
 * - `verified`      — no unsupported claims were flagged and grounding held.
 * - `partial`       — some claims were flagged unverified (downgraded / stripped).
 * - `insufficient`  — grounding confidence is low or the validation failed.
 * - `unchecked`     — no validator verdict was produced for this response.
 */
export type SISMEvidenceStatus = "verified" | "partial" | "insufficient" | "unchecked";

export function deriveEvidenceStatus(input: {
  ok?: boolean;
  grounding?: SISMValidationGrounding | null;
}): SISMEvidenceStatus {
  const grounding = input.grounding ?? null;
  if (!grounding) return "unchecked";

  const flagged =
    (grounding.unsupportedCount ?? 0) > 0 || (grounding.numericalClaimsFlagged ?? 0) > 0;

  if (flagged) return "partial";
  if (input.ok === false || grounding.confidence === "low") return "insufficient";
  return "verified";
}
