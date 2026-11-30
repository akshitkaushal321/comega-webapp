import test from "node:test";
import assert from "node:assert/strict";
import {
  analyseQuestion,
  classifyRequestKind,
  detectIntent,
  detectLanguage,
  detectTone,
  expandQueries,
  getUnsupportedSentences,
  isFollowUpRequest,
  languageGuidance,
  resolveFollowUp,
  summarizeSnippet,
} from "../src/lib/ai/nlp.ts";
import { selectRelevantHistoryWithReason } from "../src/lib/ai/conversation-context.ts";

test("detects language and intent from the question", () => {
  assert.equal(detectLanguage("What is mitosis?"), "en");
  assert.equal(detectLanguage("माइटोसिस क्या है?"), "hi");
  assert.equal(detectLanguage("kya mitosis hota hai"), "hinglish");
  assert.equal(detectIntent("Compare mitosis and meiosis"), "comparison");
  assert.equal(detectIntent("What is a cell?"), "definition");
  assert.equal(detectIntent("Latest research on CRISPR"), "current_info");
});

test("extracts keyphrases and expands queries for retrieval", () => {
  const analysis = analyseQuestion("Explain how mitochondria produce ATP in cells", "Biology", []);
  assert.ok(analysis.keyphrases.includes("mitochondria"));
  assert.ok(analysis.keyphrases.includes("atp"));
  assert.ok(analysis.queries.length >= 2);
  assert.ok(analysis.resolvedQuestion.includes("mitochondria"));
  assert.equal(expandQueries({ question: "hi", keyphrases: [], subjectTitle: "", intent: "general" }).length, 1);
});

test("resolves follow-up questions against recent turns", () => {
  const resolved = resolveFollowUp("Why is it important?", ["Explain photosynthesis in plants"]);
  assert.match(resolved, /photosynthesis/i);
  assert.equal(resolveFollowUp("Normal question", ["Old question"]), "Normal question");
});

test("keeps casual conversation internal and uses web RAG only for study/research", () => {
  const kind = (question: string) => classifyRequestKind(question, analyseQuestion(question, "Biology", []));

  // Normal talk — no external research.
  for (const question of [
    "Hi",
    "How are you?",
    "Thanks a lot!",
    "Who created you?",
    "Are you ChatGPT?",
    "I'm feeling tired today",
    "What's up?",
    "That's great, keep going",
  ]) {
    assert.equal(kind(question), "conversation", `expected conversation for: ${question}`);
  }

  // Research / analysis / study / knowledge — external research allowed.
  for (const question of [
    "What is photosynthesis?",
    "Explain how mitochondria produce ATP",
    "Compare mitosis and meiosis",
    "Latest research on CRISPR gene editing",
    "Give me notes on the water cycle for my exam",
    "Analyse the causes of the French Revolution",
    "What are the advantages of renewable energy?",
  ]) {
    assert.equal(kind(question), "research", `expected research for: ${question}`);
  }
});

test("adapts language and tone to casual Hinglish, Hindi and English", () => {
  // Casual Hinglish with a single strong marker is still Hinglish.
  assert.equal(detectLanguage("mujhe photosynthesis samjhao"), "hinglish");
  assert.equal(detectLanguage("batao ye kaise hoga"), "hinglish");
  assert.equal(detectLanguage("kya matlab hai iska"), "hinglish");
  assert.equal(detectLanguage("Explain how enzymes work, please"), "en");
  assert.equal(detectLanguage("एन्जाइम कैसे काम करते हैं?"), "hi");

  assert.equal(detectTone("yo batao kya chal raha"), "casual");
  assert.equal(detectTone("Kindly explain the difference in detail"), "formal");
  assert.equal(detectTone("Explain the process of photosynthesis"), "neutral");

  const analysis = analyseQuestion("aur iska example do", "Biology", ["Explain enzyme action in cells"]);
  assert.equal(analysis.language, "hinglish");
  assert.equal(analysis.isFollowUp, true);

  const guidance = languageGuidance({ language: "hinglish", tone: "casual", compact: true, isFollowUp: true });
  assert.match(guidance, /Roman Hindi/);
  assert.match(guidance, /Do NOT switch to Devanagari/);
  assert.match(guidance, /follow-up/i);
  assert.match(guidance, /medium-length, small-text paragraph/);
  assert.match(guidance, /at most one small emoji/);
});

test("keeps the antecedent exchange for multilingual follow-ups", () => {
  assert.equal(isFollowUpRequest("iska matlab kya hai"), true);
  assert.equal(isFollowUpRequest("What is photosynthesis?"), false);

  const history = [
    { role: "user" as const, content: "Explain enzyme action in cells" },
    { role: "assistant" as const, content: "Enzymes lower activation energy and speed up reactions." },
  ];
  const unrelated = "What is the capital of France?";
  const dropped = selectRelevantHistoryWithReason(history, unrelated, 2000);
  const kept = selectRelevantHistoryWithReason(history, unrelated, 2000, true);
  assert.equal(dropped.reason, "topic_change");
  assert.equal(kept.messages.length, 2);
});

test("summarizes snippets and flags unsupported sentences", () => {
  const short = summarizeSnippet("Short clean sentence.", 200);
  assert.equal(short, "Short clean sentence.");
  const long = summarizeSnippet("First sentence is here. Second sentence contains more useful study information and context.", 40);
  assert.ok(long.length <= 45);
  const unsupported = getUnsupportedSentences("This claim is supported [1]. This other claim has no reference at all and is quite long.", 1);
  assert.equal(unsupported.length, 1);
  assert.match(unsupported[0], /no reference/);
});
