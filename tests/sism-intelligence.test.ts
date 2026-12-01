import test from "node:test";
import assert from "node:assert/strict";
import { createContextAwarenessSystem } from "../src/lib/sism/context.ts";
import { createResponseArchitectureSystem } from "../src/lib/sism/planner.ts";
import { createIntelligenceSystem } from "../src/lib/sism/intelligence.ts";
import type { SISMAnalysis, SISMRequest } from "../src/types/sism.ts";

function makeAnalysis(overrides: Partial<SISMAnalysis> = {}): SISMAnalysis {
  return {
    language: "en",
    script: "latin",
    tone: "neutral",
    intent: "general",
    keyphrases: ["quicksort", "pivot", "partition"],
    isFollowUp: false,
    resolvedQuestion: "Explain how quicksort partitioning works in Python",
    queries: ["quicksort partitioning Python"],
    requestKind: "research",
    ambiguity: false,
    confidence: 0.85,
    complexity: "moderate",
    responseDepth: "structured",
    ...overrides,
  };
}

function makeRequest(overrides: Partial<SISMRequest> = {}): SISMRequest {
  return {
    requestId: "req-1",
    userId: "user-1",
    conversationId: "conv-1",
    message: "Explain how quicksort partitioning works in Python",
    history: [],
    effort: "medium",
    responseLanguage: "auto",
    allowExternalResearch: false,
    allowWebImages: false,
    ...overrides,
  };
}

test("context system ranks relevant subject paragraphs ahead of earlier unrelated ones and preserves order", () => {
  const contextSystem = createContextAwarenessSystem();
  const analysis = makeAnalysis({
    keyphrases: ["mitochondria", "ATP"],
    resolvedQuestion: "How does mitochondria produce ATP?",
  });

  const request = makeRequest({
    message: "How does mitochondria produce ATP?",
    subjectContext: {
      subjectId: "bio-1",
      subjectTitle: "Biology",
      files: [
        {
          name: "notes.md",
          mimeType: "text/markdown",
          content: [
            "Chapter 1: Cell membrane lipids form a phospholipid bilayer around the cytoplasm.",
            "Golgi apparatus modifies and packages proteins for secretion.",
            "Definition: Mitochondria are double-membrane organelles that generate ATP via oxidative phosphorylation.",
            "The proton gradient across the inner mitochondrial membrane drives ATP synthase.",
          ].join("\n\n"),
        },
      ],
    },
  });

  const ctx = contextSystem.build({ request, analysis, budgetChars: 220 });
  assert.match(ctx.subjectExcerpt, /Mitochondria are double-membrane organelles/);
  assert.match(ctx.subjectExcerpt, /proton gradient/);
  assert.ok(!ctx.subjectExcerpt.includes("Golgi apparatus"));
  assert.ok(
    ctx.subjectExcerpt.indexOf("Mitochondria") < ctx.subjectExcerpt.indexOf("proton gradient")
  );
});

test("planner adapts sections for coding queries", () => {
  const planner = createResponseArchitectureSystem();
  const plan = planner.plan({
    analysis: makeAnalysis({ intent: "general" }),
    evidence: { evidence: [], sources: [] },
    effort: "medium",
  });

  assert.deepEqual(plan.sections, ["direct_answer", "example", "mistakes", "summary"]);
});

test("intelligence system deduplicates local notes and injects coding/calculation guidance", async () => {
  const intelligence = createIntelligenceSystem();
  let capturedSystem = "";

  const gateway = {
    async *stream(params: { systemInstruction: string }) {
      capturedSystem = params.systemInstruction;
      yield "Here is how it works.";
      return { model: "test-model", finishReason: "stop" as const };
    },
  };

  const analysis = makeAnalysis({ intent: "calculation" });
  const request = makeRequest({
    effort: "low",
    subjectContext: {
      subjectId: "cs-1",
      subjectTitle: "Algorithms",
      files: [{ name: "algo.md", mimeType: "text/markdown", content: "Quicksort uses a pivot to partition arrays." }],
    },
  });

  const stream = intelligence.generate({
    request,
    analysis,
    context: {
      messages: [{ role: "user", content: "What is sorting?" }],
      subjectExcerpt: "Quicksort uses a pivot to partition arrays.",
      studentSnapshot: "",
      references: ["quicksort"],
      charBudgetUsed: 50,
      traceReason: "relevant_history",
    },
    memory: { preferences: {}, summaries: [], consentedFacts: [] },
    evidence: {
      evidence: [
        {
          id: "local-1",
          kind: "local",
          title: "algo.md",
          text: "Quicksort uses a pivot to partition arrays.",
          sourceId: "local-1",
          score: 1,
        },
      ],
      sources: [],
    },
    plan: {
      sections: ["direct_answer", "formula", "example", "mistakes"],
      formatFlags: { table: false, chart: false, resource: false, math: true, images: false },
      depth: "balanced",
      maxOutputTokens: 2048,
    },
    style: {
      tone: "neutral",
      register: "en",
      emojiLevel: "none",
      verbosity: "balanced",
      restrictions: [],
    },
    gateway,
  });

  for await (const _event of stream) {
    // drain stream
  }

  // Local note text appears once (under STUDENT NOTES), not duplicated in buildComegaSystemPrompt
  const occurrences = capturedSystem.split("Quicksort uses a pivot to partition arrays.").length - 1;
  assert.equal(occurrences, 1);
  assert.match(capturedSystem, /VERIFICATION:/);
  assert.match(capturedSystem, /CODE QUALITY:/);
  assert.match(capturedSystem, /CONVERSATION CONTINUITY:/);
});
