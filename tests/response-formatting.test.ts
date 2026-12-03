import test from "node:test";
import assert from "node:assert/strict";
import { EFFORT_PROFILES } from "../src/lib/ai/effort.ts";
import { buildComegaSystemPrompt } from "../src/lib/ai/system-prompt.ts";
import { createPersonalityAdaptationSystem } from "../src/lib/sism/personality.ts";
import { isCasualConversation } from "../src/lib/sism/conversation-mode.ts";
import { createResponseArchitectureSystem } from "../src/lib/sism/planner.ts";
import { analyseQuestion } from "../src/lib/ai/nlp.ts";
import { buildPersonalityPolicy } from "../src/lib/ai/personality-policy.ts";
import type { SISMAnalysis, SISMResponsePlan } from "../src/types/sism.ts";

const plan: SISMResponsePlan = {
  sections: ["direct_answer", "summary"],
  formatFlags: {},
  depth: "balanced",
  maxOutputTokens: 2048,
};

function analysisFor(message: string, overrides: Partial<SISMAnalysis> = {}): SISMAnalysis {
  const base = analyseQuestion(message, "", [], []);
  return {
    ...base,
    script: "latin",
    requestKind: "conversation",
    ambiguity: false,
    confidence: 0.8,
    ...overrides,
  };
}

function adapt(analysis: SISMAnalysis) {
  return createPersonalityAdaptationSystem().adapt({ analysis, plan, preferences: {} });
}

test("master prompt forbids unstructured walls of text", () => {
  const prompt = buildComegaSystemPrompt();
  assert.match(prompt, /NON-NEGOTIABLE/);
  assert.match(prompt, /Never return a wall of text/i);
  assert.match(prompt, /LEAD WITH THE ANSWER/i);
  assert.match(prompt, /double asterisks/i);
  assert.match(prompt, /CITE INLINE/i);
});

test("master prompt gives a concise, accurate SISM and CPIE overview", () => {
  const prompt = buildComegaSystemPrompt();
  assert.match(prompt, /SISM \(Series of Intelligence Systems Modules\)/);
  assert.match(prompt, /CPIE \(Core Precised Intelligence Engine\)/);
  assert.match(prompt, /CPIE provides learning context; SISM handles the response intelligence pipeline/i);
  assert.match(prompt, /Explain this briefly only when asked/i);
});

test("every effort level asks for a structured, scannable answer with citations", () => {
  for (const effort of ["low", "medium", "high"] as const) {
    const guidance = EFFORT_PROFILES[effort].promptGuidance;
    assert.match(guidance, /`##`|headline|heading/i, `${effort} needs headings`);
    assert.match(guidance, /bullet|numbered|steps/i, `${effort} needs lists`);
    assert.match(guidance, /cite|\[n\]/i, `${effort} needs citations`);
  }
});

test("a study question phrased casually keeps full structured formatting", () => {
  // Classifier may label casual wording as conversation; the answer style must
  // still be a structured study answer, not one compact chat paragraph.
  const analysis = analysisFor("okk yaar yeh machine learning kya hota hai?", {
    requestKind: "conversation",
    intent: "definition",
  });
  const style = adapt(analysis);
  assert.equal(style.formatting, "structured");
  assert.match(style.restrictions.join(" "), /scannable|dense paragraph/i);
  assert.doesNotMatch(style.restrictions.join(" "), /No headings, tables/);

  const planResult = createResponseArchitectureSystem().plan({
    analysis,
    evidence: { evidence: [], sources: [] },
    effort: "medium",
  });
  assert.deepEqual(planResult.sections, ["direct_answer", "reasoning", "example", "summary"]);
});

test("genuine conversation stays compact", () => {
  const style = adapt(analysisFor("How was your day?", { intent: "general" }));
  assert.equal(style.formatting, "compact");
  assert.match(style.restrictions.join(" "), /No headings, tables/);
});

test("feelings stay casual even when the intent detector says current_info", () => {
  assert.equal(
    isCasualConversation({ requestKind: "conversation", intent: "current_info" }),
    true
  );
  const style = adapt(
    analysisFor("I feel tired today", {
      requestKind: "conversation",
      intent: "current_info",
    })
  );
  assert.equal(style.formatting, "compact");
});

test("emoji guidance stays restrained even for study answers", () => {
  const analysis = analysisFor("Explain photosynthesis", { intent: "definition" });
  const style = adapt(analysis);
  assert.notEqual(style.emojiLevel, "expressive");
  assert.match(buildPersonalityPolicy({ analysis }), /Use no emoji on this turn/i);
});
