import test from "node:test";
import assert from "node:assert/strict";
import { analyseQuestion, classifyRequestKind } from "../src/lib/ai/nlp.ts";
import { selectRelevantHistoryWithReason, type HistoryEntry } from "../src/lib/ai/conversation-context.ts";
import { createContextAwarenessSystem } from "../src/lib/sism/context.ts";
import type { SISMAnalysis, SISMRequest } from "../src/types/sism.ts";

function exchange(user: string, assistant: string): HistoryEntry[] {
  return [
    { role: "user", content: user },
    { role: "assistant", content: assistant },
  ];
}

function select(history: HistoryEntry[], prompt: string, budget = 4000, compress = true) {
  const recent = history.filter((turn) => turn.role === "user").slice(-3).map((turn) => turn.content);
  const analysis = analyseQuestion(prompt, "", recent, history);
  return selectRelevantHistoryWithReason(history, analysis.resolvedQuestion, budget, analysis.isFollowUp, {
    analysis: {
      resolvedQuestion: analysis.resolvedQuestion,
      entities: analysis.keyphrases,
      intent: analysis.intent,
      isFollowUp: analysis.isFollowUp,
      followUpKind: analysis.followUpKind,
      ambiguous: analysis.ambiguousFollowUp,
    },
    compress,
  });
}

function joined(messages: HistoryEntry[]): string {
  return messages.map((turn) => turn.content).join("\n");
}

test("keeps the active topic through an unrelated interruption", () => {
  const history = [
    ...exchange("Explain photosynthesis in plants", "Photosynthesis converts light into glucose using chlorophyll."),
    ...exchange("What is the capital of France?", "Paris is the capital of France."),
    ...exchange("Tell me about the Calvin cycle", "The Calvin cycle fixes carbon dioxide during photosynthesis."),
  ];
  const result = select(history, "What about its disadvantages?");
  const text = joined(result.messages);
  assert.match(text, /photosynthesis|calvin/i);
  assert.doesNotMatch(text, /Paris|capital of France/i);
});

test("a genuine topic change drops all unrelated turns", () => {
  const history = exchange("Explain enzyme action in cells", "Enzymes lower activation energy.");
  const result = select(history, "What is RNA interference?");
  assert.equal(result.messages.length, 0);
  assert.equal(result.reason, "topic_change");
});

test("an incomplete continuation follows the most recent active thread", () => {
  const history = [
    ...exchange("Explain photosynthesis", "It converts light into chemical energy."),
    ...exchange("Who won the cricket match?", "India won by five wickets."),
  ];
  const result = select(history, "And then?");
  const text = joined(result.messages);
  assert.match(text, /cricket|India won/i);
  assert.doesNotMatch(text, /photosynthesis/i);
});

test("a correction keeps the turn being corrected, not older interpretations", () => {
  const history = [
    ...exchange("Where does photosynthesis happen?", "It happens in the roots."),
    ...exchange("Is that right?", "Most plants do it in leaf chloroplasts."),
  ];
  const result = select(history, "Nahi, mera matlab chloroplast hai");
  const text = joined(result.messages);
  assert.match(text, /chloroplast/i);
  assert.doesNotMatch(text, /roots/i);
});

test("Hindi and Hinglish multi-turn context is retained", () => {
  const history = exchange("माइटोसिस क्या है?", "माइटोसिस कोशिका विभाजन की प्रक्रिया है।");
  const result = select(history, "aur iska example do");
  assert.ok(result.messages.length > 0);
  assert.match(joined(result.messages), /माइटोसिस/);
});

test("indirect follow-ups without repeated keywords still resolve", () => {
  const history = exchange("Explain photosynthesis in plants", "Light energy becomes glucose in chloroplasts.");
  const result = select(history, "How does that work?");
  assert.ok(result.messages.length > 0);
  assert.match(joined(result.messages), /photosynthesis|chloroplasts/i);
});

test("multiple plausible antecedents are reported as ambiguous", () => {
  const history = [
    ...exchange("Explain photosynthesis", "It makes glucose from light."),
    ...exchange("Explain mitosis", "It divides the nucleus into two cells."),
  ];
  const result = select(history, "Why?");
  assert.equal(result.ambiguous, true);
  assert.ok((result.topics || []).some((topic) => /photosynthesis|mitosis/i.test(topic)));
});

test("compression preserves entities and decisions under a tight budget", () => {
  const longAnswer =
    "Photosynthesis begins when chlorophyll absorbs light. " +
    "Light reactions split water and release oxygen, producing ATP and NADPH. " +
    "The Calvin cycle then fixes carbon dioxide into glucose. " +
    "In summary, the key result is glucose and oxygen; therefore plants store chemical energy.";
  const history = exchange("Explain photosynthesis in detail", longAnswer);
  const result = select(history, "Explain photosynthesis", 180, true);
  assert.equal(result.compressed, true);
  const text = joined(result.messages);
  assert.match(text, /photosynthesis/i);
  assert.match(text, /glucose|chlorophyll|carbon/i);
  assert.ok(text.includes("…"));
});

test("SISM context system exposes topics, ambiguity and a meaning summary", () => {
  const history = [
    ...exchange("Explain neural networks", "Neural networks learn patterns through weighted layers."),
    ...exchange("What is gradient descent?", "Gradient descent adjusts weights to reduce error."),
  ];
  const recent = ["Explain neural networks", "What is gradient descent?"];
  const message = "How does it update weights?";
  const base = analyseQuestion(message, "", recent, history);
  const analysis: SISMAnalysis = {
    ...base,
    script: "latin",
    requestKind: classifyRequestKind(message, base),
    ambiguity: Boolean(base.ambiguousFollowUp),
    confidence: 0.8,
  };
  const request: SISMRequest = {
    requestId: "req-test",
    conversationId: "conv-test",
    message: "How does it update weights?",
    history,
    effort: "medium",
    responseLanguage: "auto",
    allowExternalResearch: true,
  };
  const context = createContextAwarenessSystem().build({ request, analysis, budgetChars: 1200 });
  assert.ok(context.messages.length > 0);
  assert.ok(context.topics && context.topics.length > 0);
  assert.equal(context.references.length > 0, true);
  assert.match(context.contextSummary || "", /Active topics|topics/i);
  assert.match(joined(context.messages), /gradient|weights|neural/i);
});
