import test from "node:test";
import assert from "node:assert/strict";
import { analyseQuestion, classifyRequestKind } from "../src/lib/ai/nlp.ts";
import { buildPersonalityPolicy } from "../src/lib/ai/personality-policy.ts";
import type { SISMAnalysis } from "../src/types/sism.ts";

function analysisFor(message: string, overrides: Partial<SISMAnalysis> = {}): SISMAnalysis {
  const base = analyseQuestion(message, "", [], []);
  return {
    ...base,
    script: base.language === "hi" ? "devanagari" : "latin",
    requestKind: classifyRequestKind(message, base),
    ambiguity: Boolean(base.ambiguousFollowUp),
    confidence: 0.8,
    ...overrides,
  };
}

test("the shared policy stays warm, authentic, honest and separate from answer structure", () => {
  const policy = buildPersonalityPolicy({ analysis: analysisFor("What is ATP?") });
  assert.match(policy, /warm, patient, supportive and nurturing/i);
  assert.match(policy, /do not claim to be human/i);
  assert.match(policy, /State uncertainty plainly/i);
  assert.match(policy, /does not change facts, evidence/i);
  assert.doesNotMatch(policy, /Use a `##` headline|Use bullet|write \\d+ sentences/i);
});

test("emotional distress gets warm support while staying emoji restrained", () => {
  const policy = buildPersonalityPolicy({ analysis: analysisFor("I'm stressed about exams; explain recursion") });
  assert.match(policy, /kind, nurturing language/i);
  assert.match(policy, /Include one small, context-fitting emoji/i);
});

test("self-criticism is met with motivation without turning it into a lesson", () => {
  const analysis = analysisFor("I'm a failure. I keep messing everything up.");
  const policy = buildPersonalityPolicy({ analysis });
  assert.equal(analysis.emotionalSignal?.state, "sadness");
  assert.match(policy, /not automatically as a study problem/i);
  assert.match(policy, /gently challenge the harsh label/i);
  assert.match(policy, /a mistake does not make someone a failure/i);
  assert.match(policy, /Include one small, context-fitting emoji/i);
});

test("multi-turn style signals stay separate from the current emotional response", () => {
  const history = [
    { role: "user" as const, content: "haha yes, keep it short 😂" },
    { role: "assistant" as const, content: "Sure." },
    { role: "user" as const, content: "lol tell me a quick joke" },
    { role: "assistant" as const, content: "A short joke." },
  ];
  const analysis = analyseQuestion("I'm a failure today", "", [], history);
  assert.equal(analysis.adaptiveProfile?.style, "friendly");
  assert.equal(analysis.adaptiveProfile?.humor, "playful");
  assert.equal(analysis.adaptiveProfile?.emoji, "light");
  assert.equal(analysis.adaptiveProfile?.verbosity, "concise");
  assert.equal(analysis.emotionalSignal?.state, "sadness");
  const policy = buildPersonalityPolicy({ analysis });
  assert.match(policy, /Listen and acknowledge/i);
  assert.match(policy, /never during distress/i);
});

test("achievement and failure get different, situation-aware responses", () => {
  const success = buildPersonalityPolicy({ analysis: analysisFor("I passed! I actually did it!") });
  assert.match(success, /Share the user's positive moment/i);
  const setback = buildPersonalityPolicy({ analysis: analysisFor("I failed my exam") });
  assert.equal(analysisFor("I failed my exam").emotionalSignal?.state, "disappointment");
  assert.match(setback, /Acknowledge the disappointment with genuine warmth/i);
});

test("explicit remembered humor preferences outrank inferred playful patterns", () => {
  const analysis = analyseQuestion("lol okay", "", [], [
    { role: "user", content: "haha that was funny" },
    { role: "user", content: "lol" },
  ]);
  const policy = buildPersonalityPolicy({ analysis, preferences: { humor: "avoid" } });
  assert.match(policy, /user prefers no humor/i);
});

test("emotion intensity, negation, mixed feelings and sarcasm are distinguished", () => {
  const mild = analyseQuestion("I feel a little annoyed", "", [], []);
  const intense = analyseQuestion("I am REALLY, REALLY frustrated!!!", "", [], []);
  assert.equal(mild.emotionalSignal?.state, "frustration");
  assert.ok((intense.emotionalSignal?.intensity ?? 0) > (mild.emotionalSignal?.intensity ?? 0));
  assert.equal(analyseQuestion("I'm not anxious anymore", "", [], []).emotionalSignal?.state, "neutral");
  assert.equal(analyseQuestion("I'm not anxious but nervous about the exam", "", [], []).emotionalSignal?.state, "anxiety");
  const mixed = analyseQuestion("I'm excited but nervous about tomorrow", "", [], []);
  assert.equal(mixed.emotionalSignal?.mixed, true);
  assert.notEqual(mixed.emotionalSignal?.secondaryState, mixed.emotionalSignal?.state);
  const sarcastic = analyseQuestion("Great, another error", "", [], []);
  assert.equal(sarcastic.emotionalSignal?.sarcasm, true);
  assert.equal(sarcastic.emotionalSignal?.state, "frustration");
});

test("recent emotional context carries into follow-up, shifts, and honors forget requests", () => {
  const history = [{ role: "user" as const, content: "I'm anxious about my exam" }, { role: "assistant" as const, content: "Let's work through it." }];
  const followUp = analyseQuestion("Can you show one example?", "", ["I'm anxious about my exam"], history);
  assert.equal(followUp.emotionalSignal?.state, "anxiety");
  assert.equal(followUp.emotionalSignal?.inherited, true);
  assert.ok((followUp.emotionalSignal?.intensity ?? 1) < 0.58);
  const unrelated = analyseQuestion("What is ATP?", "", [], history);
  assert.equal(unrelated.emotionalSignal?.state, "neutral");
  const shifted = analyseQuestion("I'm excited now", "", [], history);
  assert.deepEqual(shifted.emotionalSignal?.shift, { from: "anxiety", to: "excitement" });
  const forgotten = analyseQuestion("Forget that I was anxious. What is ATP?", "", [], history);
  assert.equal(forgotten.emotionalSignal?.forgetRequested, true);
  assert.equal(forgotten.emotionalSignal?.state, "neutral");
});

test("confusion changes the explanation approach without changing facts", () => {
  const policy = buildPersonalityPolicy({ analysis: analysisFor("I still don't understand how recursion works") });
  assert.match(policy, /explain the point more simply/i);
  assert.match(policy, /different concrete example/i);
});

test("a correction is handled directly and respectfully", () => {
  const analysis = analysisFor("No, I meant chloroplast", { followUpKind: "correction" });
  const policy = buildPersonalityPolicy({ analysis });
  assert.match(policy, /Treat a correction seriously/i);
  assert.match(policy, /fix your own error plainly/i);
});

test("emoji use is more situational while explicit no-emoji preferences still win", () => {
  const neutral = buildPersonalityPolicy({ analysis: analysisFor("What is ATP?") });
  assert.match(neutral, /Use no emoji on this turn/i);

  const expressiveStress = buildPersonalityPolicy({
    analysis: analysisFor("I feel anxious today"),
    communicationStyle: "friendly",
    emojiLevel: "expressive",
  });
  assert.match(expressiveStress, /Include one small, context-fitting emoji/i);

  const excited = buildPersonalityPolicy({ analysis: analysisFor("I'm excited, I finally understand this!") });
  assert.match(excited, /Include one small, context-fitting emoji/i);

  const confused = buildPersonalityPolicy({ analysis: analysisFor("I am confused about this idea") });
  assert.match(confused, /lightbulb for a helpful explanation/i);
  const noEmoji = buildPersonalityPolicy({ analysis: analysisFor("I feel anxious today"), preferences: { emojiLevel: "none" } });
  assert.match(noEmoji, /Use no emoji on this turn/i);
});

test("formal delivery stays precise and humor remains conditional", () => {
  const policy = buildPersonalityPolicy({ analysis: analysisFor("Kindly explain this", { tone: "formal" }) });
  assert.match(policy, /precise, polished and respectful/i);
  assert.match(policy, /light wit only when it fits a low-stakes moment/i);
  assert.match(policy, /never force a joke/i);
});
