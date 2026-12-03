import test from "node:test";
import assert from "node:assert/strict";
import {
  analyseQuestion,
  classifyRequestKind,
  languageGuidance,
} from "../src/lib/ai/nlp.ts";

type Turn = { role: "user" | "assistant"; content: string };

const turns: Turn[] = [
  { role: "user", content: "Explain photosynthesis in plants" },
  {
    role: "assistant",
    content:
      "Photosynthesis converts light into glucose using chlorophyll in the chloroplasts. The light reactions and the Calvin cycle work together.",
  },
];
const recent = ["Explain photosynthesis in plants"];

const analyse = (question: string, history: Turn[] = turns, questions = recent) =>
  analyseQuestion(question, "", questions, history);

test("'Why?' resolves the previous statement without web or image search", () => {
  const result = analyse("Why?");
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "reference");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
  assert.equal(classifyRequestKind("Why?", result), "conversation");
});

test("'Acha, aisi baat hai kya?' is a conversational Hinglish reaction", () => {
  const question = "Acha, aisi baat hai kya?";
  const result = analyse(question);
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "reaction");
  assert.equal(result.language, "hinglish");
  assert.equal(result.resolvedQuestion, question, "must not attach an unrelated topic");
  assert.equal(classifyRequestKind(question, result), "conversation");
  assert.match(languageGuidance({ language: result.language, tone: result.tone, followUpKind: "reaction" }), /conversational reaction/);
});

test("'How so?' explains the specific previous point", () => {
  const result = analyse("How so?");
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "reference");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
});

test("'Give an example' keeps the current topic", () => {
  const result = analyse("Give an example");
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "elaboration");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
});

test("'Aur batao' continues the previous Hinglish discussion", () => {
  const question = "Aur batao";
  const result = analyse(question);
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "continuation");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
  assert.equal(classifyRequestKind(question, result), "conversation");
});

test("'Make it shorter' rewrites the previous response", () => {
  const result = analyse("Make it shorter");
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "elaboration");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
  assert.match(languageGuidance({ language: "en", tone: "neutral", followUpKind: "elaboration" }), /Rewrite your previous answer/);
});

test("'What about its disadvantages?' resolves the pronoun from relevant history", () => {
  const mixedHistory: Turn[] = [
    { role: "user", content: "What is the capital of France?" },
    { role: "assistant", content: "The capital of France is Paris." },
    ...turns,
  ];
  const result = analyse("What about its disadvantages?", mixedHistory, [
    "What is the capital of France?",
    "Explain photosynthesis in plants",
  ]);
  assert.equal(result.isFollowUp, true);
  assert.match(result.resolvedQuestion, /photosynthesis/i);
  assert.doesNotMatch(result.resolvedQuestion, /france|paris/i);
});

test("'Nahi, mera matlab...' is treated as a correction and triggers RAG for study context", () => {
  const question = "Nahi, mera matlab Calvin cycle hai";
  const result = analyse(question);
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "correction");
  assert.match(result.resolvedQuestion, /correcting the previous answer/i);
  // Corrections to study topics should trigger RAG to maintain context and fetch updates
  assert.equal(classifyRequestKind(question, result), "research");
});

test("genuinely new questions never inherit an unrelated topic", () => {
  for (const question of [
    "What is mitosis?",
    "Give an example of respiration.",
    "Why does photosynthesis happen?",
  ]) {
    const result = analyse(question);
    assert.equal(result.isFollowUp, false, `unexpected follow-up: ${question}`);
    assert.equal(result.followUpKind, "new");
    assert.equal(result.resolvedQuestion, question);
  }
});

test("multiple plausible antecedents are flagged for clarification", () => {
  const result = analyse("Why?", turns, ["Explain photosynthesis", "Compare mitosis and meiosis"]);
  assert.equal(result.ambiguousFollowUp, true);
  assert.match(
    languageGuidance({ language: "en", tone: "neutral", followUpKind: "reference", ambiguousFollowUp: true }),
    /clarifying question/
  );
});

test("follow-ups without history are flagged, not silently repurposed", () => {
  const result = analyse("Why?", [], []);
  assert.equal(result.isFollowUp, true);
  assert.equal(result.ambiguousFollowUp, true);
  assert.equal(result.resolvedQuestion, "Why?");
});
