import test from "node:test";
import assert from "node:assert/strict";
import { analyseQuestion, classifyRequestKind } from "../src/lib/ai/nlp.ts";
import { classifyImagePermission } from "../src/lib/sism/image-permission.ts";
import { createResponseArchitectureSystem } from "../src/lib/sism/planner.ts";
import type { SISMAnalysis, SISMRequest } from "../src/types/sism.ts";

type Turn = { role: "user" | "assistant"; content: string };

function analysisFor(message: string, history: Turn[] = []): SISMAnalysis {
  const recent = history.filter((turn) => turn.role === "user").slice(-3).map((turn) => turn.content);
  const base = analyseQuestion(message, "", recent, history);
  return {
    ...base,
    script: "latin",
    requestKind: classifyRequestKind(message, base),
    ambiguity: Boolean(base.ambiguousFollowUp),
    confidence: 0.8,
  };
}

function permissionFor(message: string, history: Turn[] = []) {
  const analysis = analysisFor(message, history);
  return classifyImagePermission({
    message,
    analysis,
    history,
  });
}

const allowedCases: Array<[string, string]> = [
  ["What is artificial intelligence?", "knowledge"],
  ["Explain neural networks clearly", "explanation"],
  ["Research SpaceX and its launches", "research"],
  ["Analyse the causes of the French Revolution", "analysis"],
  ["Compare RTX 5090 and RTX 4090", "comparison"],
];

const blockedCases: string[] = [
  "Hi, I am Akshit and this is RTX 5090",
  "Solve for x using the formula for AI",
  "Write a Python program that uses AI",
  "Summarize this article about AI",
  "Plan a study schedule for AI",
  "Should I choose AI or ML?",
  "Translate this AI paragraph into Hindi",
  "Aur batao",
];

test("all five allowed categories retrieve in both Medium and High effort", () => {
  const planner = createResponseArchitectureSystem();
  for (const [message, category] of allowedCases) {
    const permission = permissionFor(message);
    assert.equal(permission.allowed, true, `expected ${category} to be allowed`);
    assert.ok(permission.intents.includes(category as never), `${category} not detected in ${message}`);
    assert.ok(permission.entities.length > 0);
    assert.ok(permission.visualKind);
    for (const effort of ["medium", "high"] as const) {
      const analysis = analysisFor(message);
      const plan = planner.plan({
        analysis,
        evidence: { evidence: [], sources: [] },
        effort,
        imagePermission: permission,
      });
      assert.equal(plan.formatFlags.images, true, `${effort} blocked ${category}`);
    }
  }
});

test("all blocked categories stay image-free in both efforts, even with a known entity", () => {
  const planner = createResponseArchitectureSystem();
  const history: Turn[] = [
    { role: "user", content: "Explain neural networks" },
    { role: "assistant", content: "Neural networks use layers of weighted nodes." },
  ];
  for (const message of blockedCases) {
    const permission = permissionFor(message, history);
    assert.equal(permission.allowed, false, `expected blocked: ${message}`);
    for (const effort of ["medium", "high"] as const) {
      const plan = planner.plan({
        analysis: analysisFor(message, history),
        evidence: { evidence: [], sources: [] },
        effort,
        imagePermission: permission,
      });
      assert.equal(plan.formatFlags.images, false, `${effort} allowed images for ${message}`);
    }
  }
});

test("visual representation is derived from the request, not from memorised examples", () => {
  assert.equal(permissionFor("Show me emissions data as a chart").visualKind, "chart");
  assert.equal(permissionFor("Explain how the circuit works").visualKind, "technical");
  assert.equal(permissionFor("Explain how photosynthesis works").visualKind, "diagram");
  assert.equal(permissionFor("What does a blue whale look like?").visualKind, "photograph");
  assert.equal(permissionFor("Compare RTX 5090 and RTX 4090").visualKind, "product");
  assert.equal(permissionFor("What is a neural network?").visualKind, "illustration");
});

test("comparison retrieves two exact-subject visuals; others stay minimal", () => {
  const comparison = permissionFor("Compare RTX 5090 and RTX 4090");
  assert.equal(comparison.suggestedCount, 2);
  assert.equal(comparison.entityGroups.length, 2);
  assert.equal(permissionFor("What is AI?").suggestedCount, 2);
});

test("English, Hindi and Hinglish requests produce the same permission policy", () => {
  const english = permissionFor("Explain photosynthesis");
  const hinglish = permissionFor("photosynthesis kaise kaam karta hai explain karo");
  const hindi = permissionFor("प्रकाश संश्लेषण कैसे काम करता है?");
  for (const result of [english, hinglish, hindi]) {
    assert.equal(result.allowed, true);
    assert.ok(result.entities.length > 0);
    assert.ok(result.visualKind);
  }
});
