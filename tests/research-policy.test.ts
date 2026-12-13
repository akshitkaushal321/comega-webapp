import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveResearchPolicy,
  shouldTriggerExternalResearch,
} from "../src/lib/ai/external-search.ts";

const knowledge = {
  useExternalResearch: true,
  requestKind: "research" as const,
  intent: "definition",
  question: "Explain photosynthesis simply",
};

test("casual conversation disables external research at every effort", () => {
  for (const effort of ["low", "medium", "high", "max"] as const) {
    const decision = resolveResearchPolicy({
      ...knowledge,
      requestKind: "conversation",
      isCasual: true,
      effort,
    });
    assert.equal(decision.mode, "off");
    assert.equal(decision.reason, "casual_conversation");
  }
  // requestKind alone also gates casual turns when isCasual is omitted.
  assert.equal(
    resolveResearchPolicy({ ...knowledge, requestKind: "conversation" }).mode,
    "off"
  );
});

test("low effort knowledge stays fast with no web research", () => {
  const decision = resolveResearchPolicy({ ...knowledge, effort: "low" });
  assert.equal(decision.mode, "off");
  assert.equal(decision.reason, "low_effort");
});

test("medium effort knowledge uses fast semantic research", () => {
  const decision = resolveResearchPolicy({ ...knowledge, effort: "medium" });
  assert.equal(decision.mode, "auto");
  assert.equal(decision.reason, "medium_effort_knowledge");
  assert.equal(shouldTriggerExternalResearch({ ...knowledge, effort: "medium", intent: knowledge.intent }), true);
});

test("high and max effort knowledge use one deep-lite pass", () => {
  for (const effort of ["high", "max"] as const) {
    const decision = resolveResearchPolicy({ ...knowledge, effort });
    assert.equal(decision.mode, "deep-lite");
    assert.equal(decision.reason, "high_effort_knowledge");
  }
});

test("internal-document questions stay on internal hybrid RAG", () => {
  const decision = resolveResearchPolicy({
    ...knowledge,
    question: "Summarise the second law from my physics notes",
    effort: "high",
  });
  assert.equal(decision.mode, "off");
  assert.equal(decision.reason, "internal_document");
});

test("image/PDF attachments force fast research even for casual or low-effort turns", () => {
  for (const base of [
    { ...knowledge, requestKind: "conversation" as const, isCasual: true, effort: "low" as const },
    { ...knowledge, effort: "low" as const },
    { ...knowledge, question: "What is in my uploaded notes?", effort: "medium" as const },
  ]) {
    const decision = resolveResearchPolicy({ ...base, hasAttachments: true });
    assert.equal(decision.mode, "auto");
    assert.equal(decision.reason, "attachments_forced");
  }
});

test("the user master switch still wins over forced attachment research", () => {
  const decision = resolveResearchPolicy({
    ...knowledge,
    useExternalResearch: false,
    hasAttachments: true,
  });
  assert.equal(decision.mode, "off");
  assert.equal(decision.reason, "user_disabled");
});

test("legacy four-argument callers keep their default-on medium behaviour", () => {
  assert.equal(shouldTriggerExternalResearch({ ...knowledge, intent: knowledge.intent }), true);
  assert.equal(
    shouldTriggerExternalResearch({
      useExternalResearch: true,
      requestKind: "research",
      intent: "current_info",
      question: "What is the latest CUDA release in 2026?",
    }),
    true
  );
  assert.equal(
    shouldTriggerExternalResearch({
      useExternalResearch: true,
      requestKind: "conversation",
      intent: "general",
      question: "Hi",
    }),
    false
  );
});
