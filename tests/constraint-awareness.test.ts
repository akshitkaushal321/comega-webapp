import test from "node:test";
import assert from "node:assert/strict";
import { extractConstraints, analyseQuestion } from "../src/lib/ai/nlp.ts";
import { createIntelligenceSystem } from "../src/lib/sism/intelligence.ts";
import type { SISMAnalysis, SISMRequest } from "../src/types/sism.ts";

test("extractConstraints: mandatory budget/limit constraints are detected", () => {
  const result = extractConstraints(
    "Design a study plan for 30 days with a budget of $500 and at most 2 hours per day. Avoid caffeine."
  );
  assert.ok(result.mandatory.length >= 3, `expected >=3 mandatory, got ${result.mandatory.length}`);
  const joined = result.mandatory.join(" ").toLowerCase();
  assert.match(joined, /budget/i);
  assert.match(joined, /at most|2 hours/i);
  assert.match(joined, /avoid/i);
  assert.deepEqual(result.preferences, []);
});

test("extractConstraints: preferences are separated from mandatory constraints", () => {
  const result = extractConstraints(
    "Build a workout routine. Ideally include yoga. Prefer morning sessions if possible. Must not exceed 45 minutes."
  );
  assert.ok(result.mandatory.length >= 1);
  assert.match(result.mandatory.join(" ").toLowerCase(), /must not exceed|45 minutes/i);
  assert.ok(result.preferences.length >= 2, `expected >=2 preferences, got ${result.preferences.length}`);
  const pref = result.preferences.join(" ").toLowerCase();
  assert.match(pref, /ideally|yoga/i);
  assert.match(pref, /prefer|morning/i);
});

test("extractConstraints: returns empty for unconstrained requests", () => {
  const result = extractConstraints("Explain how photosynthesis works in simple terms.");
  assert.deepEqual(result.mandatory, []);
  assert.deepEqual(result.preferences, []);
});

test("analyseQuestion propagates constraints into the analysis", () => {
  const analysis = analyseQuestion(
    "Compare two laptops under $800 with at least 16GB RAM. Prefer lightweight models.",
    "General",
    [],
    [],
    "medium"
  );
  assert.ok(analysis.constraints);
  assert.ok((analysis.constraints?.mandatory.length ?? 0) >= 2);
  assert.ok((analysis.constraints?.preferences.length ?? 0) >= 1);
});

test("intelligence system injects a CONSTRAINTS block into the system prompt", async () => {
  const intelligence = createIntelligenceSystem();
  let capturedSystem = "";

  const gateway = {
    async *stream(params: { systemInstruction: string }) {
      capturedSystem = params.systemInstruction;
      yield "ok";
      return { model: "test-model", finishReason: "stop" as const };
    },
  };

  const analysis: SISMAnalysis = {
    language: "en",
    script: "latin",
    tone: "neutral",
    intent: "general",
    keyphrases: ["laptop"],
    isFollowUp: false,
    resolvedQuestion: "Compare two laptops under $800",
    queries: ["laptop comparison"],
    requestKind: "research",
    ambiguity: false,
    confidence: 0.9,
    complexity: "moderate",
    responseDepth: "structured",
    constraints: {
      mandatory: ["under $800", "at least 16GB RAM"],
      preferences: ["lightweight"],
    },
  };

  const request: SISMRequest = {
    requestId: "req-c",
    conversationId: "conv-c",
    message: "Compare two laptops under $800",
    history: [],
    effort: "medium",
    responseLanguage: "en",
    allowExternalResearch: false,
  };

  const stream = intelligence.generate({
    request,
    analysis,
    context: {
      messages: [],
      subjectExcerpt: "",
      studentSnapshot: "",
      references: [],
      charBudgetUsed: 0,
      traceReason: "test",
    },
    memory: { preferences: {}, summaries: [], consentedFacts: [] },
    evidence: { evidence: [], sources: [] },
    plan: {
      sections: ["direct_answer", "comparison", "summary"],
      formatFlags: { table: true, chart: false, resource: false, math: false, images: false },
      depth: "balanced",
      maxOutputTokens: 1024,
    },
    style: { tone: "neutral", register: "en", emojiLevel: "none", verbosity: "balanced", restrictions: [] },
    gateway,
  });

  for await (const event of stream) {
    void event;
  }

  assert.match(capturedSystem, /CONSTRAINTS \(extracted deterministically/);
  assert.match(capturedSystem, /under \$800/);
  assert.match(capturedSystem, /at least 16GB RAM/);
  assert.match(capturedSystem, /lightweight/);
  assert.match(capturedSystem, /Never violate mandatory constraints/);
});