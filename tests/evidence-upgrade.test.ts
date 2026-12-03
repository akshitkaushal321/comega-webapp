import test from "node:test";
import assert from "node:assert/strict";
import { deriveEvidenceStatus } from "../src/lib/sism/evidence-status.ts";
import type { SISMValidationGrounding } from "../src/types/sism.ts";

function grounding(
  confidence: SISMValidationGrounding["confidence"],
  unsupportedCount = 0,
  numericalClaimsFlagged = 0
): SISMValidationGrounding {
  return {
    confidence,
    unsupportedCount,
    unsupportedSentences: [],
    numericalClaimsFlagged,
  };
}

test("status is 'verified' when no claims were flagged and grounding held", () => {
  const status = deriveEvidenceStatus({
    ok: true,
    grounding: grounding("high"),
  });
  assert.equal(status, "verified");
});

test("status is 'partial' when unsupported claims were flagged", () => {
  const status = deriveEvidenceStatus({
    ok: false,
    grounding: grounding("medium", 1, 1),
  });
  assert.equal(status, "partial");
});

test("status is 'insufficient' when grounding confidence is low", () => {
  assert.equal(
    deriveEvidenceStatus({ ok: true, grounding: grounding("low") }),
    "insufficient"
  );
  assert.equal(deriveEvidenceStatus({ ok: false, grounding: grounding("high") }), "insufficient");
});

test("status is 'insufficient' when grounding confidence is low or validation failed", () => {
  assert.equal(
    deriveEvidenceStatus({ ok: true, grounding: grounding("low") }),
    "insufficient"
  );
  assert.equal(deriveEvidenceStatus({ ok: false, grounding: grounding("high") }), "insufficient");
});

test("status is 'unchecked' when no validator verdict is available", () => {
  assert.equal(deriveEvidenceStatus({}), "unchecked");
  assert.equal(deriveEvidenceStatus({ ok: true }), "unchecked");
});

test("status is 'partial' when numerical claims are flagged", () => {
  const status = deriveEvidenceStatus({
    ok: true,
    grounding: grounding("high", 0, 1),
  });
  assert.equal(status, "partial");
});

test("status reflects mixed state - flagged claims + low confidence", () => {
  const status = deriveEvidenceStatus({
    ok: true,
    grounding: grounding("medium", 2, 0),
  });
  assert.equal(status, "partial");
});