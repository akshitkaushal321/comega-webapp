import test from "node:test";
import assert from "node:assert/strict";
import { analyseQuestion, classifyRequestKind } from "../src/lib/ai/nlp.ts";
import { shouldTriggerExternalResearch } from "../src/lib/ai/external-search.ts";

test("RAG activates for informational questions with question words", () => {
  const analysis = analyseQuestion("What is photosynthesis?", "", [], [], "medium");
  const kind = classifyRequestKind("What is photosynthesis?", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for comparison questions", () => {
  const analysis = analyseQuestion("Compare neural networks and decision trees", "", [], [], "medium");
  const kind = classifyRequestKind("Compare neural networks and decision trees", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for current info questions about recent topics", () => {
  const analysis = analyseQuestion("What is the latest news about AI regulation?", "", [], [], "medium");
  const kind = classifyRequestKind("What is the latest news about AI regulation?", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for causal questions (why/How does)", () => {
  const analysis = analyseQuestion("Why does the sky appear blue?", "", [], [], "medium");
  const kind = classifyRequestKind("Why does the sky appear blue?", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for procedural questions (how to)", () => {
  const analysis = analyseQuestion("How do I solve this equation?", "", [], [], "medium");
  const kind = classifyRequestKind("How do I solve this equation?", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for definition questions", () => {
  const analysis = analyseQuestion("What is the Pythagorean theorem?", "", [], [], "medium");
  const kind = classifyRequestKind("What is the Pythagorean theorem?", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for exam prep questions", () => {
  const analysis = analyseQuestion("How do I revise for my biology exam?", "", [], [], "medium");
  const kind = classifyRequestKind("How do I revise for my biology exam?", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for calculation questions", () => {
  const analysis = analyseQuestion("What is the value of pi?", "", [], [], "medium");
  const kind = classifyRequestKind("What is the value of pi?", analysis);
  assert.equal(kind, "research");
});

test("Conversation stays internal for greetings", () => {
  const analysis = analyseQuestion("Hi there!", "", [], [], "medium");
  const kind = classifyRequestKind("Hi there!", analysis);
  assert.equal(kind, "conversation");
});

test("Conversation stays internal for thanks", () => {
  const analysis = analyseQuestion("Thanks for the help!", "", [], [], "medium");
  const kind = classifyRequestKind("Thanks for the help!", analysis);
  assert.equal(kind, "conversation");
});

test("Conversation stays internal for short reactions", () => {
  const analysis = analyseQuestion("Acha, aisi baat hai kya?", "", [], [], "medium");
  const kind = classifyRequestKind("Acha, aisi baat hai kya?", analysis);
  assert.equal(kind, "conversation");
});

test("Conversation stays internal for feelings", () => {
  const analysis = analyseQuestion("I feel sad today", "", [], [], "medium");
  const kind = classifyRequestKind("I feel sad today", analysis);
  assert.equal(kind, "conversation");
});

test("Conversation stays internal for product/account questions", () => {
  const analysis = analyseQuestion("How do I reset my password?", "", [], [], "medium");
  const kind = classifyRequestKind("How do I reset my password?", analysis);
  assert.equal(kind, "conversation");
});

test("Conversation stays internal for meta questions about the AI", () => {
  const analysis = analyseQuestion("Who are you?", "", [], [], "medium");
  const kind = classifyRequestKind("Who are you?", analysis);
  assert.equal(kind, "conversation");
});

test("Follow-up to study question stays as research even when brief", () => {
  const analysis = analyseQuestion("What about the second point? in biology", "biology", [], [], "medium");
  analysis.isFollowUp = true;
  analysis.intent = "definition";
  const kind = classifyRequestKind("What about the second point? in biology", analysis);
  assert.equal(kind, "research");
});

test("Conversation stays internal for very brief messages (≤6 words)", () => {
  const analysis = analyseQuestion("Hi", "", [], [], "medium");
  const kind = classifyRequestKind("Hi", analysis);
  assert.equal(kind, "conversation");

  const analysis2 = analyseQuestion("What?", "", [], [], "medium");
  const kind2 = classifyRequestKind("What?", analysis2);
  assert.equal(kind2, "conversation");
});

test("RAG activates for topic-rich questions with 2+ keyphrases and 8+ words", () => {
  const analysis = analyseQuestion("What are the advantages and disadvantages of remote work?", "", [], [], "medium");
  const kind = classifyRequestKind("What are the advantages and disadvantages of remote work?", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for research-style questions even with general intent", () => {
  const analysis = analyseQuestion("Tell me everything about climate change in detail recently", "", [], [], "medium");
  const kind = classifyRequestKind("Tell me everything about climate change in detail recently", analysis);
  assert.equal(kind, "research");
});

test("RAG activates for short knowledge questions, not just long ones", () => {
  for (const question of [
    "What is ML?",
    "machine learning",
    "Photosynthesis",
    "define entropy",
    "Newton second law",
  ]) {
    const analysis = analyseQuestion(question, "", [], [], "medium");
    assert.equal(classifyRequestKind(question, analysis), "research", `expected RAG for: ${question}`);
  }
});

test("RAG activates for summaries and key-point requests", () => {
  for (const question of [
    "Give me a summary of the French Revolution",
    "Summarize photosynthesis",
    "key points of chapter 3",
  ]) {
    const analysis = analyseQuestion(question, "", [], [], "medium");
    assert.equal(classifyRequestKind(question, analysis), "research", `expected RAG for: ${question}`);
  }
});

test("RAG activates for follow-up requests that ask for more depth", () => {
  for (const question of ["Tell me more", "Can you elaborate on that?", "tell me more about the Calvin cycle"]) {
    const analysis = analyseQuestion(question, "", [], [], "medium");
    assert.equal(classifyRequestKind(question, analysis), "research", `expected RAG for: ${question}`);
  }
});

test("long casual small talk stays out of RAG", () => {
  for (const question of [
    "Hey, that was such a fun day at the park yesterday with everyone",
    "I had a really long day at work today and I am exhausted",
    "My friend and I watched a movie last night, it was so funny",
    "just chilling at home nothing much going on",
    "haha yeah I totally get what you mean now",
  ]) {
    const analysis = analyseQuestion(question, "", [], [], "medium");
    assert.equal(classifyRequestKind(question, analysis), "conversation", `expected conversation for: ${question}`);
  }
});

test("personal chat and study statements are separated correctly", () => {
  const personal = analyseQuestion("Do you like pizza", "", [], [], "medium");
  assert.equal(classifyRequestKind("Do you like pizza", personal), "conversation");

  const study = analyseQuestion("I am studying photosynthesis", "", [], [], "medium");
  assert.equal(classifyRequestKind("I am studying photosynthesis", study), "research");

  // "tension" is an emotion word but also a physics topic — must not block RAG.
  const physics = analyseQuestion("What is surface tension?", "", [], [], "medium");
  assert.equal(classifyRequestKind("What is surface tension?", physics), "research");
});

test("invalidating a reaction question: 'ok but why...' still triggers RAG", () => {
  const question = "ok but why does that happen";
  const analysis = analyseQuestion(question, "", [], [], "medium");
  assert.equal(classifyRequestKind(question, analysis), "research");
});

test("study follow-ups asking for a new aspect trigger RAG, bare references do not", () => {
  const history = [
    { role: "user" as const, content: "Explain photosynthesis in plants" },
    { role: "assistant" as const, content: "Photosynthesis converts light into glucose using chlorophyll." },
  ];
  const recent = ["Explain photosynthesis in plants"];

  const aspect = "What about its disadvantages?";
  const aspectAnalysis = analyseQuestion(aspect, "", recent, history);
  assert.equal(classifyRequestKind(aspect, aspectAnalysis), "research");

  const why = "Why?";
  const whyAnalysis = analyseQuestion(why, "", recent, history);
  assert.equal(classifyRequestKind(why, whyAnalysis), "conversation");
});

test("external research follows the same default-on policy", () => {
  const trigger = (question: string) => {
    const analysis = analyseQuestion(question, "", [], [], "medium");
    return shouldTriggerExternalResearch({
      useExternalResearch: true,
      requestKind: classifyRequestKind(question, analysis),
      intent: analysis.intent,
      question,
    });
  };

  for (const question of ["What is ML?", "Photosynthesis", "Give me a summary of WW2", "Tell me more about AI"]) {
    assert.equal(trigger(question), true, `expected web RAG for: ${question}`);
  }
  for (const question of ["Hi", "thanks", "I feel tired today", "Do you like pizza"]) {
    assert.equal(trigger(question), false, `expected no web RAG for: ${question}`);
  }
  // Questions about the student's own material stay on internal hybrid RAG.
  assert.equal(trigger("Explain Newton's second law from my physics notes"), false);
  // Disabled external research always short-circuits.
  const analysis = analyseQuestion("What is ML?", "", [], [], "medium");
  assert.equal(
    shouldTriggerExternalResearch({
      useExternalResearch: false,
      requestKind: "research",
      intent: analysis.intent,
      question: "What is ML?",
    }),
    false
  );
});