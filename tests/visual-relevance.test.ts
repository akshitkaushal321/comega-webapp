import test from "node:test";
import assert from "node:assert/strict";
import { isVisuallyRelevant } from "../src/lib/sism/visual-relevance.ts";

const base = { requestKind: "research" as const, intent: "definition" as const };

test("asks for images on explicit visual requests", () => {
  assert.equal(isVisuallyRelevant({ ...base, question: "Show me images of the Taj Mahal" }), true);
  assert.equal(isVisuallyRelevant({ ...base, question: "What does a mitochondrion look like?" }), true);
});

test("asks for images on inherently visual topics", () => {
  assert.equal(isVisuallyRelevant({ ...base, question: "Explain Gothic architecture with examples" }), true);
});

test("stays off for casual chat, calculations and plain theory", () => {
  assert.equal(isVisuallyRelevant({ ...base, requestKind: "conversation", question: "Show me a photo of my notes" }), false);
  assert.equal(isVisuallyRelevant({ ...base, intent: "calculation", question: "Show me a diagram of the equation" }), false);
  assert.equal(isVisuallyRelevant({ ...base, question: "Explain the capital of France" }), false);
});
