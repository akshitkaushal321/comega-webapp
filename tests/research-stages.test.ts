import test from "node:test";
import assert from "node:assert/strict";
import { createSISMOrchestrator } from "../src/lib/sism/orchestrator.ts";
import { createKnowledgeSystem } from "../src/lib/sism/knowledge.ts";
import { RESEARCH_STAGES, RESEARCH_STAGE_LABELS, isResearchStage } from "../src/lib/sism/research-stages.ts";
import type { ProviderGateway, SISMRequest } from "../src/types/sism.ts";

test("research stages follow the documented activity order", () => {
  assert.deepEqual([...RESEARCH_STAGES], [
    "understanding",
    "retrieval",
    "evaluating",
    "preparing",
    "verifying",
  ]);
});

test("research stage labels are human readable and unique", () => {
  const labels = Object.values(RESEARCH_STAGE_LABELS);
  assert.equal(labels.length, new Set(labels).size);
  assert.equal(RESEARCH_STAGE_LABELS.understanding, "Understanding question");
  assert.equal(RESEARCH_STAGE_LABELS.retrieval, "Retrieving information");
  assert.equal(RESEARCH_STAGE_LABELS.evaluating, "Evaluating sources");
  assert.equal(RESEARCH_STAGE_LABELS.preparing, "Preparing response");
  assert.equal(RESEARCH_STAGE_LABELS.verifying, "Verifying evidence");
});

test("isResearchStage accepts known stages and rejects unknown values", () => {
  assert.equal(isResearchStage("understanding"), true);
  assert.equal(isResearchStage("verifying"), true);
  assert.equal(isResearchStage("not-a-stage"), false);
  assert.equal(isResearchStage(undefined), false);
  assert.equal(isResearchStage(null), false);
});

test("orchestrator emits research stages in order over the tutor stream", async () => {
  const gateway: ProviderGateway = {
    async *stream() {
      yield "Photosynthesis converts light energy into chemical energy.";
      return { model: "test-model", finishReason: "stop" };
    },
  };
  const knowledge = createKnowledgeSystem({
    retrieveChunks: async () => ({
      formattedContext: "",
      matchedChunks: [],
      sourceCitations: [],
    }),
    searchExternal: async () => ({
      sources: [],
      formattedContext: "",
      analysis: { intent: "general", keyphrases: [], language: "en", tone: "neutral", isFollowUp: false, resolvedQuestion: "", queries: [] },
    }),
  });

  const orchestrator = createSISMOrchestrator({ gateway, knowledge });
  const stages: string[] = [];
  const request: SISMRequest = {
    requestId: "req-research-stages",
    conversationId: "conv-1",
    message: "What is photosynthesis?",
    history: [],
    effort: "medium",
    responseLanguage: "en",
    allowExternalResearch: true,
    allowWebImages: false,
  };

  for await (const event of orchestrator.run(request)) {
    if (event.type === "stage") {
      stages.push(event.stage);
    }
  }

  assert.deepEqual(stages, [
    "understanding",
    "retrieval",
    "evaluating",
    "preparing",
    "verifying",
  ]);
});
