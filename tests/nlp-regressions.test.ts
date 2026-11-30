import test from "node:test";
import assert from "node:assert/strict";
import {
  analyseQuestion,
  classifyRequestKind,
  detectIntent,
  detectTone,
  isFollowUpRequest,
  resolveFollowUp,
} from "../src/lib/ai/nlp.ts";

const kind = (question: string, history: string[] = []) =>
  classifyRequestKind(question, analyseQuestion(question, "Biology", history));

test("intent precedence puts calculation before procedure and adds causal", () => {
  assert.equal(detectIntent("Solve for x using the formula."), "calculation");
  assert.equal(detectIntent("Why does photosynthesis happen?"), "causal");
  assert.equal(detectIntent("How does a ribosome work?"), "causal");
  assert.equal(detectIntent("How to solve a quadratic equation"), "procedure");
  assert.equal(detectIntent("Compare mitosis and meiosis"), "comparison");
  assert.equal(detectIntent("Latest research on CRISPR"), "current_info");
  assert.equal(detectIntent("What is ATP?"), "definition");
});

test("tone stays neutral for short academic questions", () => {
  assert.equal(detectTone("What is ATP?"), "neutral");
  assert.equal(detectTone("Explain the process of photosynthesis"), "neutral");
  assert.equal(detectTone("yo batao kya chal raha"), "casual");
  assert.equal(detectTone("Kindly explain the difference"), "formal");
  assert.equal(detectTone("Give an example of photosynthesis."), "neutral");
});

test("keyphrases exclude English stopwords and include Devanagari terms", () => {
  const english = analyseQuestion(
    "What is the difference between photosynthesis and respiration?",
    "Biology",
    []
  );
  assert.ok(english.keyphrases.includes("photosynthesis"));
  assert.ok(english.keyphrases.includes("respiration"));
  assert.ok(!english.keyphrases.includes("the"));
  assert.ok(!english.keyphrases.includes("and"));
  assert.ok(!english.keyphrases.includes("for"));

  const hindi = analyseQuestion("माइटोसिस क्या है?", "", []);
  assert.ok(hindi.keyphrases.includes("माइटोसिस"), `got: ${hindi.keyphrases.join(", ")}`);
  assert.ok(!hindi.keyphrases.includes("क्या"));
  assert.equal(hindi.language, "hi");
  assert.equal(hindi.intent, "definition");
});

test("research gating skips greetings, introductions, feelings and product questions", () => {
  for (const question of [
    "Hi, I am Akshit. I built an app.",
    "I am stressed about my project.",
    "What is Comega?",
    "How does Comega tutor work?",
    "I feel tired today",
    "Hello, my name is Akshit",
  ]) {
    assert.equal(kind(question), "conversation", `expected conversation for: ${question}`);
  }

  for (const question of [
    "What is ATP?",
    "Why does photosynthesis happen?",
    "Solve for x using the formula.",
    "Analyse the causes of the French Revolution",
  ]) {
    assert.equal(kind(question), "research", `expected research for: ${question}`);
  }
});

test("only genuine anaphoric follow-ups inherit context", () => {
  assert.equal(isFollowUpRequest("aur iska example do"), true);

  const fresh = analyseQuestion("Give an example of photosynthesis.", "Biology", [
    "Explain enzyme action in cells",
  ]);
  assert.equal(fresh.isFollowUp, false);
  assert.ok(!fresh.resolvedQuestion.includes("enzyme"));

  const realFollowUp = analyseQuestion("Make it shorter.", "Biology", [
    "Explain photosynthesis in plants",
  ]);
  assert.equal(realFollowUp.isFollowUp, true);
  assert.match(resolveFollowUp("Make it shorter.", ["Explain photosynthesis in plants"]), /photosynthesis/i);

  const noHistory = analyseQuestion("Make it shorter.", "Biology", []);
  assert.equal(noHistory.isFollowUp, true);
  assert.equal(noHistory.ambiguousFollowUp, true);
});
