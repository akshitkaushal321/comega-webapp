import test from "node:test";
import assert from "node:assert/strict";
import { decomposeQuery } from "../src/lib/sism/query-decomposer.ts";
import { classifyAuthorityTier, extractDeepExcerpt } from "../src/lib/ai/external-search.ts";
import { createKnowledgeSystem } from "../src/lib/sism/knowledge.ts";
import { createSISMOrchestrator } from "../src/lib/sism/orchestrator.ts";
import type {
  ProviderGateway,
  SISMAnalysis,
  SISMRequest,
  SISMTurnTelemetry,
} from "../src/types/sism.ts";

test("Pillar 1: authority tiering and deep excerpt extraction preserve exact figures", () => {
  assert.equal(classifyAuthorityTier("pib.gov.in"), 1);
  assert.equal(classifyAuthorityTier("hai.stanford.edu"), 1);
  assert.equal(classifyAuthorityTier("reuters.com"), 2);
  assert.equal(classifyAuthorityTier("random-tech-blog.io"), 3);

  const rawHtml = [
    "<p>Navigation menu item.</p>",
    "<p>IndiaAI Mission empanelled 18,693 GPUs in 2026 to expand sovereign compute access for startups and academia.</p>",
    "<p>Tata Electronics Dholera fab targets 28nm to 50nm mature nodes with an investment of Rs 91,000 crore.</p>",
  ].join("\n\n");

  const excerpt = extractDeepExcerpt(rawHtml, ["IndiaAI", "GPUs", "Dholera", "28nm"], 400);
  assert.match(excerpt, /18,693 GPUs/);
  assert.match(excerpt, /28nm to 50nm/);
});

test("Pillar 2: decomposes multi-entity strategic query into parallel sub-queries with year anchor", () => {
  const result = decomposeQuery({
    question: "Compare IndiaAI Mission GPU deployment, C-DAC Pune, Semicon 2.0, and Tata Dholera fab specs",
    intent: "comparison",
    keyphrases: ["IndiaAI", "GPU", "C-DAC", "Semicon", "Dholera"],
    now: new Date("2026-12-01T00:00:00Z"),
  });

  assert.equal(result.routeClass, "DEEP_COMPARATIVE_ANALYSIS");
  assert.equal(result.isMultiEntity, true);
  assert.ok(result.subQueries.length >= 2 && result.subQueries.length <= 4);
  assert.ok(result.subQueries.every((sq) => sq.query.includes("2026")));
});

test("Pillar 3: corrective retry targets only missing entities and computes tier1SourceRatio", async () => {
  const seenQueryBatches: string[][] = [];
  const knowledge = createKnowledgeSystem({
    retrieveChunks: async () => ({
      formattedContext: "",
      matchedChunks: [],
      sourceCitations: [],
    }),
    searchExternal: async ({ queries }) => {
      seenQueryBatches.push(queries ?? []);
      if (seenQueryBatches.length === 1) {
        // Initial pass covers IndiaAI only; Dholera is missing
        return {
          sources: [
            {
              id: 1,
              title: "PIB IndiaAI Update",
              url: "https://pib.gov.in/indiaai",
              domain: "pib.gov.in",
              snippet: "IndiaAI Mission deployed 18,000 GPUs.",
              favicon: "",
              score: 0.9,
              authorityTier: 1,
            },
          ],
          formattedContext: "",
          analysis: {
            intent: "comparison",
            keyphrases: ["IndiaAI", "Dholera"],
            language: "en",
            tone: "neutral",
            isFollowUp: false,
            resolvedQuestion: "Compare IndiaAI and Tata Dholera",
            queries: queries ?? [],
          },
        };
      }
      // Retry pass returns Tata Dholera
      return {
        sources: [
          {
            id: 1,
            title: "ISM Dholera Fab",
            url: "https://ism.gov.in/dholera",
            domain: "ism.gov.in",
            snippet: "Tata Dholera fab targets 28nm nodes.",
            favicon: "",
            score: 0.88,
            authorityTier: 1,
          },
        ],
        formattedContext: "",
        analysis: {
          intent: "comparison",
          keyphrases: ["Dholera"],
          language: "en",
          tone: "neutral",
          isFollowUp: false,
          resolvedQuestion: "Tata Dholera",
          queries: queries ?? [],
        },
      };
    },
  });

  const analysis: SISMAnalysis = {
    language: "en",
    script: "latin",
    tone: "neutral",
    intent: "comparison",
    keyphrases: ["IndiaAI", "Dholera"],
    isFollowUp: false,
    resolvedQuestion: "Compare IndiaAI Mission vs Tata Dholera fab",
    queries: ["IndiaAI Mission", "Tata Dholera fab"],
    requestKind: "research",
    ambiguity: false,
    confidence: 0.9,
    routeClass: "DEEP_COMPARATIVE_ANALYSIS",
    decomposedSubQueries: [
      { entity: "IndiaAI Mission", query: "IndiaAI Mission 2026", anchorTerms: ["indiaai"] },
      { entity: "Tata Dholera", query: "Tata Dholera 2026", anchorTerms: ["dholera"] },
    ],
  };

  const bundle = await knowledge.retrieve({
    analysis,
    subjectContext: { subjectId: "policy-1", subjectTitle: "Tech Policy", files: [] },
    allowWeb: true,
    effort: "high",
    evidenceBudget: 4000,
  });

  assert.equal(seenQueryBatches.length, 2);
  assert.ok(seenQueryBatches[1][0].includes("Tata Dholera"));
  assert.equal(bundle.retryTriggered, true);
  assert.equal(bundle.tier1SourceRatio, 1);
  assert.equal(bundle.sources.length, 2);
});

test("Pillar 4 & 5: orchestrator injects 4-stage strategic synthesis and emits sism_trace telemetry", async () => {
  let capturedSystem = "";
  let capturedTelemetry: SISMTurnTelemetry | undefined;

  const gateway: ProviderGateway = {
    async *stream(params) {
      capturedSystem = params.systemInstruction;
      yield "[Verified Fact] IndiaAI Mission deployed 18,000 GPUs [1].";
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
      sources: [
        {
          id: 1,
          title: "PIB IndiaAI",
          url: "https://pib.gov.in/indiaai",
          domain: "pib.gov.in",
          snippet: "IndiaAI deployed 18,000 GPUs.",
          favicon: "",
          score: 0.9,
          authorityTier: 1,
        },
      ],
      formattedContext: "",
      analysis: {
        intent: "comparison",
        keyphrases: ["IndiaAI", "Semicon"],
        language: "en",
        tone: "neutral",
        isFollowUp: false,
        resolvedQuestion: "Compare IndiaAI vs Semicon 2.0",
        queries: ["IndiaAI", "Semicon 2.0"],
      },
    }),
  });

  const orchestrator = createSISMOrchestrator({
    gateway,
    knowledge,
    onTelemetry: (t) => {
      capturedTelemetry = t;
    },
  });

  const request: SISMRequest = {
    requestId: "req-5-pillars",
    conversationId: "conv-1",
    message: "Compare IndiaAI Mission GPU deployment vs Semicon 2.0 outlays",
    history: [],
    effort: "high",
    responseLanguage: "en",
    allowExternalResearch: true,
    allowWebImages: false,
  };

  for await (const _event of orchestrator.run(request)) {
    // drain
  }

  assert.match(capturedSystem, /STRATEGIC SYNTHESIS PROTOCOL/);
  assert.match(capturedSystem, /Announced vs\. Deployed Skepticism/);
  assert.match(capturedSystem, /Epistemic Clarity/);
  assert.ok(capturedTelemetry);
  assert.equal(capturedTelemetry.intent_route, "DEEP_COMPARATIVE_ANALYSIS");
  assert.ok(capturedTelemetry.sub_queries_count >= 2);
  assert.equal(capturedTelemetry.retrieval_mode, "external_web");
  assert.equal(capturedTelemetry.tier1_source_ratio, 1);
  assert.equal(typeof capturedTelemetry.estimated_token_cost_usd, "number");
});
