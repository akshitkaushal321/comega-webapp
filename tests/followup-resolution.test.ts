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

test("'aur simple kro' is treated as Hinglish continuation follow-up", () => {
  const result = analyse("aur simple kro");
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "continuation");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
  assert.equal(classifyRequestKind("aur simple kro", result), "conversation");
});

test("'karo simple' is treated as simplification follow-up", () => {
  const result = analyse("karo simple");
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "elaboration");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
});

test("'halka karo' is treated as shorten follow-up", () => {
  const result = analyse("halka karo");
  assert.equal(result.isFollowUp, true);
  assert.equal(result.followUpKind, "elaboration");
  assert.match(result.resolvedQuestion, /photosynthesis/i);
});

test("short reference with no content terms anchors on previous assistant topic", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "What is the capital of France?" },
    { role: "assistant", content: "The capital of France is Paris." },
    { role: "user", content: "Explain mitosis in cells" },
    { role: "assistant", content: "Mitosis is a process of cell division where a single cell divides into two identical daughter cells." },
  ];
  const recentQuestions = ["What is the capital of France?", "Explain mitosis in cells"];
  const result = analyseQuestion("explain it", "Biology", recentQuestions, history);
  assert.equal(result.isFollowUp, true);
  assert.match(result.resolvedQuestion, /mitosis/i);
  assert.doesNotMatch(result.resolvedQuestion, /france|paris/i);
});

test("topic is preserved across long conversations (6+ exchanges)", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [];
  const questions: string[] = [];
  const topics = ["photosynthesis", "cell division", "DNA replication", "protein synthesis", "genetic mutation", "natural selection"];
  for (let i = 0; i < topics.length; i++) {
    history.push({ role: "user", content: `Explain ${topics[i]}` });
    history.push({ role: "assistant", content: `${topics[i]} is an important biological process.` });
    questions.push(`Explain ${topics[i]}`);
  }
  // After discussing 6 topics, a reference should resolve to the most recent topic.
  const result = analyseQuestion("give another example", "Biology", questions, history);
  assert.equal(result.isFollowUp, true);
  assert.match(result.resolvedQuestion, /natural selection/i);
});

test("genuine topic switch does not inherit previous topic", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain photosynthesis in plants" },
    { role: "assistant", content: "Photosynthesis converts light into glucose using chlorophyll." },
  ];
  const recentQuestions = ["Explain photosynthesis in plants"];
  const result = analyseQuestion("What is the capital of France?", "Biology", recentQuestions, history);
  assert.equal(result.isFollowUp, false);
  assert.equal(result.followUpKind, "new");
  assert.equal(result.resolvedQuestion, "What is the capital of France?");
  assert.ok(result.topicChange);
  assert.equal(result.topicChange!.isNewTopic, true);
});

test("returning to earlier topic after topic switch resolves correctly", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain photosynthesis in plants" },
    { role: "assistant", content: "Photosynthesis converts light into glucose." },
    { role: "user", content: "What is the capital of France?" },
    { role: "assistant", content: "The capital of France is Paris." },
    { role: "user", content: "Go back to the first topic" },
  ];
  const recentQuestions = ["Explain photosynthesis in plants", "What is the capital of France?", "Go back to the first topic"];
  const result = analyseQuestion("Tell me more about it", "Biology", recentQuestions, history);
  assert.equal(result.isFollowUp, true);
  // Should resolve to photosynthesis, not France
  assert.match(result.resolvedQuestion, /photosynthesis/i);
  assert.doesNotMatch(result.resolvedQuestion, /paris/i);
});

test("long conversation (20+ messages) preserves topic across switches", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [];
  const questions: string[] = [];
  // 10 topic switches
  const topics = [
    "photosynthesis", "mitosis", "cell division", "DNA replication", "protein synthesis",
    "genetic mutation", "natural selection", "ecosystem", "climate change", "renewable energy"
  ];
  for (let i = 0; i < topics.length; i++) {
    history.push({ role: "user", content: `Explain ${topics[i]}` });
    history.push({ role: "assistant", content: `${topics[i]} is a key concept.` });
    questions.push(`Explain ${topics[i]}`);
  }
  // Switch back to topic 3 (DNA replication) after 7 other topics
  const result = analyseQuestion("what are DNA replication stages?", "Biology", questions, history);
  assert.equal(result.isFollowUp, true);
  assert.match(result.resolvedQuestion, /DNA replication/i);
});

test("ambiguous reference across multiple topics requires clarification", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain photosynthesis in plants" },
    { role: "assistant", content: "Photosynthesis converts light into glucose." },
    { role: "user", content: "Explain mitosis in cells" },
    { role: "assistant", content: "Mitosis divides the nucleus." },
  ];
  const recentQuestions = ["Explain photosynthesis in plants", "Explain mitosis in cells"];
  const result = analyseQuestion("Why?", "Biology", recentQuestions, history);
  assert.equal(result.isFollowUp, true);
  assert.equal(result.ambiguousFollowUp, true);
});

test("pronoun reference resolves to most recent topic after switch and return", () => {
  const history: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Explain the water cycle" },
    { role: "assistant", content: "The water cycle involves evaporation and condensation." },
    { role: "user", content: "What is Newton's first law?" },
    { role: "assistant", content: "An object at rest stays at rest." },
    { role: "user", content: "Back to the first topic, explain it more" },
  ];
  const recentQuestions = ["Explain the water cycle", "What is Newton's first law?", "Back to the first topic, explain it more"];
  const result = analyseQuestion("Tell me about it", "Biology", recentQuestions, history);
  assert.equal(result.isFollowUp, true);
  assert.match(result.resolvedQuestion, /water cycle/i);
  assert.doesNotMatch(result.resolvedQuestion, /Newton/i);
});
