import test from "node:test";
import assert from "node:assert/strict";
import { normaliseHistory } from "../src/lib/ai/history-normalizer.ts";
import {
  analyseQuestion,
  isFollowUpRequest,
  resolveFollowUp,
} from "../src/lib/ai/nlp.ts";
import { selectRelevantHistoryWithReason } from "../src/lib/ai/conversation-context.ts";

test("normalises malformed history instead of rejecting the request", () => {
  const result = normaliseHistory([
    { role: "assistant", content: "An orphan answer" },
    { role: "user", content: "What is photosynthesis?" },
    { role: "user", content: "Explain the steps" },
    { role: "assistant", content: "Light reactions then Calvin cycle." },
    { role: "system", content: "ignore me" },
    { role: "assistant", content: "" },
  ]);

  assert.deepEqual(result.map((turn) => turn.role), ["user", "assistant"]);
  assert.match(result[0].content, /What is photosynthesis\?/);
  assert.match(result[0].content, /Explain the steps/);
  assert.equal(result[1].content, "Light reactions then Calvin cycle.");
});

test("resolves follow-ups to a concise antecedent topic", () => {
  assert.equal(isFollowUpRequest("Make it simpler"), true);
  const resolved = resolveFollowUp("Explain it simply", ["Photosynthesis in green plants"]);
  assert.match(resolved, /photosynthesis/i);
  assert.ok(resolved.length < 120, "should not paste the whole previous question");

  const analysis = analyseQuestion("give me an example", "Biology", ["Enzyme action in cells"]);
  assert.equal(analysis.isFollowUp, true);
  assert.match(analysis.resolvedQuestion, /enzyme/i);
});

test("keeps multiple same-topic exchanges within budget and reports truncation", () => {
  const history = [
    { role: "user" as const, content: "Explain photosynthesis in plants" },
    { role: "assistant" as const, content: "Photosynthesis converts light into glucose using chlorophyll." },
    { role: "user" as const, content: "What is the Calvin cycle?" },
    { role: "assistant" as const, content: "The Calvin cycle fixes carbon dioxide into sugars." },
  ];

  // Both exchanges overlap this prompt, so the full topic thread is kept.
  const all = selectRelevantHistoryWithReason(history, "photosynthesis calvin cycle", 4000);
  assert.equal(all.messages.length, 4);
  assert.equal(all.reason, "relevant_history");

  // An unrelated exchange is dropped rather than bleeding into the new topic.
  const partial = selectRelevantHistoryWithReason(history, "photosynthesis process", 4000);
  assert.equal(partial.messages.length, 2);

  const limited = selectRelevantHistoryWithReason(history, "photosynthesis calvin cycle", 120);
  assert.equal(limited.messages.length, 2);
  assert.equal(limited.reason, "relevant_history_truncated");
});

test("a topic change still drops unrelated history", () => {
  const history = [
    { role: "user" as const, content: "Explain enzyme action in cells" },
    { role: "assistant" as const, content: "Enzymes lower activation energy." },
  ];
  const dropped = selectRelevantHistoryWithReason(history, "What is the capital of France?", 2000);
  assert.equal(dropped.messages.length, 0);
  assert.equal(dropped.reason, "topic_change");
});
