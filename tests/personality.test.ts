import test from "node:test";
import assert from "node:assert/strict";
import { analyseQuestion, classifyRequestKind } from "../src/lib/ai/nlp.ts";
import { createPersonalityAdaptationSystem } from "../src/lib/sism/personality.ts";
import type { SISMAnalysis, SISMResponsePlan } from "../src/types/sism.ts";

type Overrides = Partial<SISMAnalysis>;

function analysisFor(message: string, overrides: Overrides = {}, recent: string[] = []): SISMAnalysis {
  const base = analyseQuestion(message, "", recent, []);
  return {
    ...base,
    script: "latin",
    requestKind: classifyRequestKind(message, base),
    ambiguity: Boolean(base.ambiguousFollowUp),
    confidence: 0.8,
    ...overrides,
  };
}

const plan = (depth: SISMResponsePlan["depth"] = "balanced"): SISMResponsePlan => ({
  sections: ["direct_answer", "summary"],
  formatFlags: {},
  depth,
  maxOutputTokens: 2048,
});

const adapt = (
  analysis: SISMAnalysis,
  preferences: Record<string, string | number | boolean> = {},
  responsePlan = plan()
) => createPersonalityAdaptationSystem().adapt({ analysis, plan: responsePlan, preferences });

test("stable formal preference is not overwritten by one casual message", () => {
  const style = adapt(analysisFor("yo batao kya chal raha"), { communicationStyle: "formal" });
  assert.equal(style.tone, "formal");
  assert.equal(style.communicationStyle, "professional");
  assert.equal(style.emojiLevel, "none");
});

test("explicit current length request overrides a stable verbosity preference", () => {
  const shorter = adapt(analysisFor("Make it shorter", {}, ["Explain photosynthesis in detail"]), {
    verbosity: "detailed",
  });
  assert.equal(shorter.verbosity, "concise");
  assert.equal(shorter.formatting, "compact");

  const longer = adapt(analysisFor("Explain in detail"), { verbosity: "concise" });
  assert.equal(longer.verbosity, "detailed");
});

test("stable verbosity and emoji preferences persist across unrelated turns", () => {
  const preferences = { verbosity: "detailed", emojiLevel: "none", communicationStyle: "friendly" };
  const first = adapt(analysisFor("What is ATP?"), preferences);
  const second = adapt(analysisFor("Compare mitosis and meiosis"), preferences);
  assert.equal(first.verbosity, second.verbosity);
  assert.equal(first.emojiLevel, second.emojiLevel);
  assert.equal(first.communicationStyle, second.communicationStyle);
  assert.equal(first.verbosity, "detailed");
  assert.equal(first.emojiLevel, "none");
});

test("exam and comparison intents shape formatting without inventing content", () => {
  const exam = adapt(analysisFor("Give me exam notes on photosynthesis", {}, []), {}, plan("thorough"));
  assert.equal(exam.formatting, "structured");
  assert.match(exam.restrictions.join(" "), /headings|bullet/i);
  assert.doesNotMatch(exam.restrictions.join(" "), /photosynthesis/i);

  const comparison = adapt(
    analysisFor("Compare mitosis and meiosis"),
    {},
    plan("balanced")
  );
  assert.match(comparison.restrictions.join(" "), /worked example/i);
});

test("conversational replies stay compact even with a detailed preference", () => {
  const style = adapt(analysisFor("How was your day?"), { verbosity: "detailed" });
  assert.equal(style.verbosity, "concise");
  assert.equal(style.formatting, "compact");
  assert.match(style.restrictions.join(" "), /No headings, tables/);
});

test("emotional distress gets gentle delivery with optional light warmth", () => {
  const style = adapt(analysisFor("I feel lonely today"));
  assert.equal(style.emojiLevel, "light");
  assert.equal(style.communicationStyle, "friendly");
});

test("a formal stable style stays professional under emotional context", () => {
  const style = adapt(analysisFor("I am stressed about my exams"), {
    communicationStyle: "formal",
  });
  assert.equal(style.communicationStyle, "professional");
  assert.equal(style.tone, "formal");
  assert.equal(style.emojiLevel, "none");
});

test("language register is preserved for Hindi and Hinglish", () => {
  assert.equal(adapt(analysisFor("माइटोसिस क्या है?")).register, "hi");
  assert.equal(adapt(analysisFor("mujhe photosynthesis samjhao")).register, "hinglish");
  assert.equal(adapt(analysisFor("Explain neural networks")).register, "en");
});

test("expressive emoji is never inferred from casual wording alone", () => {
  const casual = adapt(analysisFor("hey dude this is so cool"));
  assert.equal(casual.emojiLevel, "light");
  const expressive = adapt(analysisFor("hey dude"), { emojiLevel: "expressive" });
  assert.equal(expressive.emojiLevel, "expressive");
});

test("correction and elaboration follow-ups change style only", () => {
  const correctionAnalysis = analysisFor(
    "Nahi, mera matlab chloroplast hai",
    {},
    ["Where does photosynthesis happen?"]
  );
  const correction = adapt(
    correctionAnalysis,
    {},
    plan("brief")
  );
  assert.equal(correction.tone, correctionAnalysis.tone);

  const elaboration = adapt(
    analysisFor("Make it shorter", {}, ["Explain photosynthesis"]),
    {},
    plan("thorough")
  );
  assert.equal(elaboration.verbosity, "concise");
});

test("confusion gets gentle re-explanation guidance without frustration", () => {
  const confused = adapt(analysisFor("I am confused about how vaccines work"));
  assert.equal(confused.communicationStyle, "friendly");
  assert.equal(confused.emojiLevel, "light");
});

test("positive casual emotion allows at most one small context-appropriate emoji", () => {
  const excited = adapt(analysisFor("That is so exciting, I finally get the diagram!"));
  assert.equal(excited.emojiLevel, "light");
});

test("emotional context is maintained gently across follow-up turns", () => {
  const followUp = adapt(analysisFor("I am stressed about my exams", {}, ["Explain photosynthesis"]), {});
  assert.equal(followUp.communicationStyle, "friendly");
  assert.equal(followUp.emojiLevel, "light");
});
