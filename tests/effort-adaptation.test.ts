import test from "node:test";
import assert from "node:assert/strict";
import { EFFORT_PROFILES } from "../src/lib/ai/effort.ts";
import {
  analyseQuestion,
  classifyRequestKind,
  detectComplexity,
  detectSecondaryIntents,
} from "../src/lib/ai/nlp.ts";
import { classifyImagePermission } from "../src/lib/sism/image-permission.ts";
import { relevanceScore } from "../src/lib/sism/image-search.ts";
import { createResponseArchitectureSystem } from "../src/lib/sism/planner.ts";
import type { WebImage } from "../src/types/research.ts";

const efforts = ["low", "medium", "high"] as const;
const analyse = (question: string, effort: (typeof efforts)[number]) =>
  analyseQuestion(question, "", [], [], effort);

function image(title: string, url: string, pageUrl: string): WebImage {
  return { id: "x", url, title, source: new URL(pageUrl).hostname, pageUrl };
}

test("classification accuracy is identical across all efforts", () => {
  for (const question of [
    "What is ATP?",
    "Why does photosynthesis happen?",
    "Compare RTX 5090 and RTX 4090",
    " Solve for x using the formula",
    "Latest research on CRISPR",
  ]) {
    const results = efforts.map((effort) => analyse(question, effort));
    const first = results[0];
    for (const result of results.slice(1)) {
      assert.equal(result.intent, first.intent, `intent drift for: ${question}`);
      assert.equal(result.language, first.language);
      assert.equal(result.tone, first.tone);
      assert.equal(result.complexity, first.complexity);
    }
  }
});

test("effort controls depth without downgrading answer intelligence", () => {
  const simple = efforts.map((effort) => analyse("What is ATP?", effort));
  assert.deepEqual(simple.map((item) => item.effort), ["low", "medium", "high"]);
  assert.deepEqual(simple.map((item) => item.responseDepth), ["brief", "brief", "structured"]);
  assert.ok(EFFORT_PROFILES.low.maxTokens < EFFORT_PROFILES.high.maxTokens);
  assert.match(EFFORT_PROFILES.low.promptGuidance, /direct|brief/i);
  assert.doesNotMatch(EFFORT_PROFILES.low.promptGuidance, /ignore|guess|poor/i);
});

test("complexity is detected inside each effort without escalating effort", () => {
  const question =
    "Compare neural networks and decision trees, explain how they work and analyse the trade-offs";
  const results = efforts.map((effort) => analyse(question, effort));
  assert.ok(results.every((item) => item.complexity === "complex"));
  assert.deepEqual(results.map((item) => item.responseDepth), ["brief", "structured", "comprehensive"]);
  assert.deepEqual(results.map((item) => item.effort), ["low", "medium", "high"]);
  assert.ok(results[0].secondaryIntents?.length === 0);
  assert.ok((results[1].secondaryIntents?.length || 0) >= 1);
  assert.ok((results[2].secondaryIntents?.length || 0) > (results[1].secondaryIntents?.length || 0));
});

test("secondary intents and query expansion scale monotonically", () => {
  const question = "Explain photosynthesis and calculate the energy yield with examples";
  const results = efforts.map((effort) => analyse(question, effort));
  for (let index = 1; index < results.length; index += 1) {
    assert.ok(results[index].queries.length >= results[index - 1].queries.length);
    assert.ok(
      (results[index].secondaryIntents?.length || 0) >=
        (results[index - 1].secondaryIntents?.length || 0)
    );
  }
  assert.deepEqual(detectSecondaryIntents(question, "definition", 0), []);
  assert.equal(detectComplexity(question), "complex");
});

test("visually useful intents keep image decisions consistent across effort", () => {
  const planner = createResponseArchitectureSystem();
  const allowed = [
    "What is a neural network?",
    "Explain neural networks",
    "Research SpaceX and its launches",
    "Analyse the French Revolution",
    "Compare RTX 5090 and RTX 4090",
  ];
  const blocked = [
    "Hi, I am Akshit and this is RTX 5090",
    "Solve for x using the formula for AI",
    "Write Python code for AI",
    "Summarize this article about AI",
    "Plan a study schedule for AI",
    "Should I choose AI or ML?",
    "Translate this AI paragraph",
    "Aur batao",
  ];

  for (const effort of efforts) {
    for (const message of allowed) {
      const base = analyse(message, effort);
      const analysis = {
        ...base,
        script: "latin" as const,
        requestKind: classifyRequestKind(message, base),
        ambiguity: false,
        confidence: 0.8,
      };
      const permission = classifyImagePermission({
        message,
        analysis,
        history: [],
      });
      assert.equal(permission.allowed, true, `${effort} blocked: ${message}`);
      assert.equal(permission.suggestedCount, message.startsWith("Compare ") ? 2 : 1, `${effort} image count differs for: ${message}`);
      const plan = planner.plan({
        analysis,
        evidence: { evidence: [], sources: [] },
        effort,
        imagePermission: permission,
      });
      assert.equal(plan.formatFlags.images, true, `${effort} planner blocked: ${message}`);
    }
    for (const message of blocked) {
      const base = analyse(message, effort);
      const analysis = {
        ...base,
        script: "latin" as const,
        requestKind: classifyRequestKind(message, base),
        ambiguity: false,
        confidence: 0.8,
      };
      const permission = classifyImagePermission({ message, analysis, history: [] });
      assert.equal(permission.allowed, false, `${effort} allowed blocked intent: ${message}`);
    }
  }
});

test("higher efforts evaluate sources and freshness more strictly", () => {
  const candidates = [
    image("Neural network diagram", "https://upload.wikimedia.org/nn.png", "https://en.wikipedia.org/wiki/Neural_network"),
    image("Neural network stock", "https://cdn.example/nn.jpg", "https://stock.example/nn"),
  ];
  const scores = efforts.map((effort) =>
    candidates.map((candidate) => relevanceScore(candidate, ["neural", "network"], "diagram", effort))
  );
  for (let index = 1; index < scores.length; index += 1) {
    assert.ok(scores[index][0] >= scores[index - 1][0]);
    assert.ok(
      scores[index][0] - scores[index][1] >= scores[index - 1][0] - scores[index - 1][1]
    );
  }

  const stale = {
    ...image("RTX 5090", "https://cdn.example/old.jpg", "https://example.com/old"),
    publishedDate: "2010-01-01",
  };
  const penalties = efforts.map((effort) => relevanceScore(stale, ["rtx", "5090"], "product", effort));
  assert.ok(penalties[0] > penalties[1]);
  assert.ok(penalties[1] > penalties[2]);
});
