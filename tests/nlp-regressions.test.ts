import test from "node:test";
import assert from "node:assert/strict";
import {
  analyseQuestion,
  classifyRequestKind,
  detectIntent,
  detectIntentWithConfidence,
  detectTone,
  detectVerbosityRequest,
  detectTopicChange,
  getTopicClusters,
  isFollowUpRequest,
  resolveFollowUp,
} from "../src/lib/ai/nlp.ts";
import { normalizeQuery } from "../src/lib/ai/query-normalizer.ts";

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

test("typo normalization maps obvious typos without touching technical terms", () => {
  assert.equal(normalizeQuery("hio").normalized, "hi");
  assert.equal(normalizeQuery("helo").normalized, "hello");
  assert.equal(normalizeQuery("explain ths").normalized, "explain this");
  // Technical terms / acronyms are never "corrected".
  assert.equal(normalizeQuery("ATP synthase").normalized, "ATP synthase");
  assert.equal(normalizeQuery("CPU cache").normalized, "CPU cache");
  assert.equal(normalizeQuery("DNA sequencing").normalized, "DNA sequencing");
  // Intentional slang / names left alone.
  assert.equal(normalizeQuery("yaar batao").normalized, "yaar batao");
});

test("typos do not flip intent to an unrelated acronym", () => {
  assert.equal(detectIntent(normalizeQuery("explain ths").normalized), "definition");
  assert.equal(detectIntent("explain ths"), "definition");
});

test("conversational follow-ups preserve the active topic", () => {
  const shorter = analyseQuestion("make it short", "Biology", [
    "Explain photosynthesis in plants",
  ]);
  assert.equal(shorter.isFollowUp, true);
  assert.match(shorter.resolvedQuestion, /photosynthesis/i);

  const again = analyseQuestion("explain again", "Biology", [
    "Explain photosynthesis in plants",
  ]);
  assert.equal(again.isFollowUp, true);
  assert.match(again.resolvedQuestion, /photosynthesis/i);

  const hinglish = analyseQuestion("aur simple kro", "Biology", [
    "Explain photosynthesis in plants",
  ]);
  assert.equal(hinglish.isFollowUp, true);
  assert.match(hinglish.resolvedQuestion, /photosynthesis/i);

  const disadvantages = analyseQuestion(
    "what about its disadvantages?",
    "Biology",
    ["Explain photosynthesis in plants"]
  );
  assert.equal(disadvantages.isFollowUp, true);
  assert.match(disadvantages.resolvedQuestion, /photosynthesis/i);

  const example = analyseQuestion("give another example", "Biology", [
    "Explain photosynthesis in plants",
  ]);
  assert.equal(example.isFollowUp, true);
  assert.match(example.resolvedQuestion, /photosynthesis/i);
});

test("greetings and casual typos stay conversation, not research", () => {
  const kind = (q: string) =>
    classifyRequestKind(q, analyseQuestion(q, "Biology", []));
  assert.equal(kind("hio"), "conversation");
  assert.equal(kind("helo"), "conversation");
  assert.equal(kind("ok thanks"), "conversation");
  assert.equal(kind("what's up"), "conversation");
});

test("intent confidence is high for clear patterns, low for general", () => {
  assert.ok(detectIntentWithConfidence("What is photosynthesis?").confidence > 0.8);
  assert.equal(detectIntentWithConfidence("What is photosynthesis?").intent, "definition");
  assert.ok(detectIntentWithConfidence("Solve for x").confidence > 0.8);
  assert.equal(detectIntentWithConfidence("Solve for x").intent, "calculation");
  // General/ambiguous gets lower confidence.
  assert.ok(detectIntentWithConfidence("ok thanks").confidence < 0.7);
  assert.equal(detectIntentWithConfidence("ok thanks").intent, "general");
});

test("Indian greetings are treated as conversation", () => {
  const kind = (q: string) =>
    classifyRequestKind(q, analyseQuestion(q, "Biology", []));
  for (const q of ["namaste", "namaskar", "vanakkam", "sat sri akal", "ram ram", "pranam", "namaste ji"]) {
    assert.equal(kind(q), "conversation", `expected conversation for: ${q}`);
  }
});

test("Hinglish verbosity requests are detected", () => {
  assert.equal(detectVerbosityRequest("aur simple kro"), "simpler");
  assert.equal(detectVerbosityRequest("karo simple"), "simpler");
  assert.equal(detectVerbosityRequest("halka karo"), "shorter");
  assert.equal(detectVerbosityRequest("saral karo"), "simpler");
  assert.equal(detectVerbosityRequest("vistar se batao"), "longer");
  assert.equal(detectVerbosityRequest("detail mein samjhao"), "longer");
});

test("typo normalization maps more student typos", () => {
  assert.equal(normalizeQuery("hlo").normalized, "hello");
  assert.equal(normalizeQuery("hw r u").normalized, "how r u");
  assert.equal(normalizeQuery("wassup").normalized, "wassup");
  // Hinglish variant typos canonicalized to Roman.
  assert.equal(normalizeQuery("kyu").normalized, "kyun");
  assert.equal(normalizeQuery("bataa").normalized, "batao");
  // Technical terms untouched.
  assert.equal(normalizeQuery("mRNA vaccine").normalized, "mRNA vaccine");
  assert.equal(normalizeQuery("PCR test").normalized, "PCR test");
});

test("typos do not flip study intent to unrelated category", () => {
  // Through analyseQuestion (which normalizes), typos resolve to correct intent.
  assert.equal(analyseQuestion("explain ths", "", [], []).intent, "definition");
  assert.equal(analyseQuestion("comapre mitosis", "", [], []).intent, "comparison");
  assert.equal(analyseQuestion("calcuate area", "", [], []).intent, "calculation");
  assert.equal(analyseQuestion("why does ths happen", "", [], []).intent, "causal");
  // Direct detectIntent on normalized text also works.
  assert.equal(detectIntent(normalizeQuery("explain ths").normalized), "definition");
  assert.equal(detectIntent(normalizeQuery("comapre mitosis").normalized), "comparison");
});

test("longer conversation history is retained for follow-up resolution", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain cell division" },
    { role: "assistant", content: "Cell division is the process by which a parent cell divides into two or more daughter cells." },
    { role: "user", content: "What about mitosis?" },
    { role: "assistant", content: "Mitosis is a type of cell division that results in two genetically identical daughter cells." },
    { role: "user", content: "Explain it" },
  ];
  const recentQuestions = ["Explain cell division", "What about mitosis?"];
  const result = analyseQuestion("Explain it", "Biology", recentQuestions, history);
  assert.equal(result.isFollowUp, true);
  assert.match(result.resolvedQuestion, /mitosis/i);
});

test("detectTopicChange flags genuinely new topics", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain photosynthesis in plants" },
    { role: "assistant", content: "Photosynthesis converts light into glucose." },
  ];
  const result = detectTopicChange("What is the capital of France?", ["Explain photosynthesis in plants"], history);
  assert.equal(result.isNewTopic, true);
  assert.ok(result.confidence > 0.7);
  assert.equal(result.clusters.length, 1);
  assert.match(result.clusters[0].topic, /photosynthesis/i);
});

test("detectTopicChange recognizes follow-ups on existing topics", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain photosynthesis in plants" },
    { role: "assistant", content: "Photosynthesis converts light into glucose." },
  ];
  const result = detectTopicChange("What are its disadvantages?", ["Explain photosynthesis in plants"], history);
  assert.equal(result.isNewTopic, false);
  assert.ok(result.confidence > 0.5);
  assert.ok(result.matchedCluster);
  assert.match(result.matchedCluster!.topic, /photosynthesis/i);
});

test("getTopicClusters groups exchanges by topic", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain photosynthesis" },
    { role: "assistant", content: "It makes glucose from light." },
    { role: "user", content: "Explain mitosis" },
    { role: "assistant", content: "It divides the nucleus." },
    { role: "user", content: "What about photosynthesis again?" },
  ];
  const clusters = getTopicClusters(history);
  assert.equal(clusters.length, 2);
  // Most recent topic first; "again" is a stopword so both map to "photosynthesis"
  assert.equal(clusters[0].topic, "photosynthesis");
  assert.equal(clusters[0].count, 2);
  assert.equal(clusters[1].topic, "mitosis");
  assert.equal(clusters[1].count, 1);
});

test("topicChange in analyseQuestion flags new topics", () => {
  const result = analyseQuestion("What is RNA interference?", "Biology", [
    "Explain photosynthesis in plants",
    "Explain mitosis in cells",
  ]);
  assert.equal(result.isFollowUp, false);
  assert.equal(result.followUpKind, "new");
  assert.ok(result.topicChange);
  assert.equal(result.topicChange!.isNewTopic, true);
  assert.ok(result.topicChange!.confidence > 0.7);
});

test("topicChange in analyseQuestion preserves follow-ups on same topic", () => {
  const result = analyseQuestion("make it shorter", "Biology", [
    "Explain photosynthesis in plants",
  ]);
  assert.equal(result.isFollowUp, true);
  assert.ok(result.topicChange);
  assert.equal(result.topicChange!.isNewTopic, false);
});

test("Hinglish topic switching is detected", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "फोटोसिंथेसिस क्या है?" },
    { role: "assistant", content: "यह प्रकाश संश्लेषण की प्रक्रिया है।" },
  ];
  const result = detectTopicChange("माइटोसिस के बारे में बताओ", ["फोटोसिंथेसिस क्या है?"], history);
  assert.equal(result.isNewTopic, true);
  assert.ok(result.confidence > 0.5);
});

test("Hinglish follow-up on same topic is not a topic switch", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "फोटोसिंथेसिस क्या है?" },
    { role: "assistant", content: "यह प्रकाश संश्लेषण की प्रक्रिया है।" },
  ];
  const result = detectTopicChange("और सरल करो", ["फोटोसिंथेसिस क्या है?"], history);
  assert.equal(result.isNewTopic, false);
});
