import test from "node:test";
import assert from "node:assert/strict";
import {
  analyseQuestion,
  classifyRequestKind,
} from "../src/lib/ai/nlp.ts";
import { classifyImagePermission } from "../src/lib/sism/image-permission.ts";
import { createResponseArchitectureSystem } from "../src/lib/sism/planner.ts";
import { extractTopicTerms, rankImages } from "../src/lib/sism/image-search.ts";
import type { WebImage } from "../src/types/research.ts";
import type { SISMAnalysis } from "../src/types/sism.ts";

type Turn = { role: "user" | "assistant"; content: string };

function permission(question: string, history: Turn[] = []) {
  const recent = history.filter((turn) => turn.role === "user").slice(-3).map((turn) => turn.content);
  const analysis = analyseQuestion(question, "", recent, history);
  return classifyImagePermission({
    message: question,
    analysis: { ...analysis, requestKind: classifyRequestKind(question, analysis) },
    history,
  });
}

function image(title: string, url: string, pageUrl: string): WebImage {
  return { id: "x", url, title, source: new URL(pageUrl).hostname, pageUrl };
}

test("allowed knowledge, explanation, research and comparison intents", () => {
  const cases: Array<[string, string]> = [
    ["What is a neural network?", "knowledge"],
    ["Explain neural networks", "explanation"],
    ["Research SpaceX launches", "research"],
    ["Compare RTX 5090 and RTX 4090", "comparison"],
    ["Analyse the causes of the French Revolution", "analysis"],
  ];
  for (const [question, expected] of cases) {
    const result = permission(question);
    assert.equal(result.allowed, true, `expected images allowed for: ${question}`);
    assert.ok(result.intents.includes(expected as never), `expected ${expected} for: ${question}`);
    assert.ok(result.entities.length > 0, `expected entities for: ${question}`);
  }
});

test("blocked conversational, emotional, creation and problem-solving turns", () => {
  for (const question of [
    "Hi, I am Akshit",
    "Acha, aisi baat hai kya?",
    "I feel lonely",
    "Write Python code",
    "Solve for x using the formula",
    "Summarize this article in three points",
    "Plan a study schedule for me",
    "Should I choose AI or ML?",
    "Translate this to Hindi",
  ]) {
    assert.equal(permission(question).allowed, false, `expected images blocked for: ${question}`);
  }
});

test("an allowed secondary intent still authorizes images", () => {
  const result = permission("Explain neural networks and write Python code for it");
  assert.equal(result.allowed, true);
  assert.ok(result.intents.includes("explanation" as never));
  assert.ok(result.intents.includes("coding" as never));
});

test("follow-ups are blocked by default unless explicitly visual", () => {
  const history: Turn[] = [
    { role: "user", content: "Explain neural networks" },
    { role: "assistant", content: "Neural networks use layers of nodes to learn patterns." },
  ];
  assert.equal(permission("Aur batao", history).allowed, false);
  assert.equal(permission("Show me an image of it", history).allowed, true);
});

test("exact entities are preserved for comparison subjects", () => {
  const result = permission("Compare RTX 5090 and RTX 4090");
  assert.ok(result.entities.some((entity) => /RTX 5090/i.test(entity)));
  assert.ok(result.entities.some((entity) => /RTX 4090/i.test(entity)));
  assert.equal(result.entityGroups.length, 2);
});

test("precise entity groups reject near-miss images", () => {
  const candidates = [
    image("RTX 4090 review", "https://cdn.example.com/rtx4090.jpg", "https://example.com/4090"),
    image("RTX 5090 review", "https://cdn.example.com/rtx5090.jpg", "https://example.com/5090"),
  ];
  const ranked = rankImages(candidates, ["rtx", "5090"], [["rtx", "5090"]]);
  assert.equal(ranked.length, 1);
  assert.match(ranked[0].title, /5090/);
});

test("knowledge questions keep exact entities but do not force images without visual value", () => {
  const cases: Array<[string, string]> = [
    ["what is ai", "ai"],
    ["what is space x", "space x"],
    ["what is crispr cas9", "crispr cas9"],
    ["describe quantum tunneling", "quantum tunneling"],
    ["what is the capital of France", "capital of france"],
  ];
  for (const [question, expectedSubject] of cases) {
    const result = permission(question);
    assert.ok(
      result.entities.some((entity) => entity.toLowerCase().includes(expectedSubject)),
      `expected subject "${expectedSubject}" in ${JSON.stringify(result.entities)}`
    );
    assert.ok(result.entityGroups.length > 0);
  }
  assert.equal(permission("what is ai").allowed, false);
  assert.equal(permission("show me a diagram of ai").allowed, true);
  assert.equal(permission("describe quantum tunneling").allowed, true);
  assert.deepEqual(extractTopicTerms("space x"), ["space", "x"]);
  assert.deepEqual(extractTopicTerms("what is AI"), ["ai"]);
});

test("no entity means no forced image retrieval", () => {
  const result = permission("Show me something interesting");
  assert.equal(result.allowed, false);
  assert.equal(result.entities.length, 0);
});

test("only a useful visual or explicit request authorizes lookup, with minimal counts", () => {
  assert.equal(permission("What is the capital of France?").allowed, false);
  assert.equal(permission("What is a neural network?").allowed, true);
  assert.equal(permission("What is a neural network?").suggestedCount, 1);
  assert.equal(permission("Compare RTX 5090 and RTX 4090").suggestedCount, 2);
  assert.equal(permission("Show me a screenshot of the Comega dashboard").visualKind, "screenshot");
  assert.equal(permission("Show me a screenshot of the Comega dashboard").allowed, true);
});

function analysisFor(message: string, history: Turn[] = []): SISMAnalysis {
  const recent = history.filter((turn) => turn.role === "user").slice(-3).map((turn) => turn.content);
  const base = analyseQuestion(message, "", recent, history);
  return {
    ...base,
    script: "latin",
    requestKind: classifyRequestKind(message, base),
    ambiguity: Boolean(base.ambiguousFollowUp),
    confidence: 0.8,
  } as SISMAnalysis;
}

test("visual topics retrieve one image and comparisons retrieve one per subject", () => {
  const cases: Array<[string, string]> = [
    ["What is photosynthesis?", "knowledge"],
    ["How does the heart pump blood?", "explanation"],
    ["Research black holes and dark matter", "research"],
    ["Analyse the French Revolution", "analysis"],
    ["Compare mitosis and meiosis", "comparison"],
  ];
  for (const [question, expected] of cases) {
    const result = permission(question);
    assert.equal(result.allowed, true, `${expected} should auto-allow images: ${question}`);
    assert.ok(result.intents.includes(expected as never), `${expected} not detected in ${question}`);
    assert.equal(result.suggestedCount, question.startsWith("Compare ") ? 2 : 1);
  }
});

test("medium and high effort preserve visually gated image counts", () => {
  const planner = createResponseArchitectureSystem();
  const cases: Array<[string, string]> = [
    ["What is the atom?", "knowledge"],
    ["Explain how the immune system responds to infection", "explanation"],
    ["Research fusion energy reactor diagram", "research"],
    ["Analyse climate change trends as a chart", "analysis"],
    ["Compare mitosis and meiosis", "comparison"],
  ];
  for (const effort of ["medium", "high"] as const) {
    for (const [question, category] of cases) {
      const result = permission(question);
      assert.equal(result.allowed, true, `${effort} blocked allowed intent: ${question}`);
      assert.equal(result.suggestedCount, question.startsWith("Compare ") ? 2 : 1, `${effort} image count differs for: ${question}`);
      assert.ok(result.intents.includes(category as never), `${category} not detected in ${question}`);
      const plan = planner.plan({
        analysis: analysisFor(question, []),
        evidence: { evidence: [], sources: [] },
        effort,
        imagePermission: result,
      });
      assert.equal(plan.formatFlags.images, true, `${effort} planner blocked: ${question}`);
      assert.ok(plan.depth);
    }
  }
});
