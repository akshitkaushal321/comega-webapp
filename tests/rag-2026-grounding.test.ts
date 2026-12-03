import test from "node:test";
import assert from "node:assert/strict";
import { shouldTriggerExternalResearch } from "../src/lib/ai/external-search.ts";
import { buildComegaSystemPrompt } from "../src/lib/ai/system-prompt.ts";
import { createValidatorSystem } from "../src/lib/sism/validator.ts";
import { createKnowledgeSystem } from "../src/lib/sism/knowledge.ts";
import { createSISMOrchestrator } from "../src/lib/sism/orchestrator.ts";
import type { ProviderGateway, SISMRequest, SISMTurnTelemetry, SISMWorkingContext } from "../src/types/sism.ts";

test("freshness gate triggers on 'As of late 2026, how many GPUs has the IndiaAI Mission officially onboarded'", () => {
  const triggered = shouldTriggerExternalResearch({
    useExternalResearch: true,
    requestKind: "research",
    intent: "general",
    question: "As of late 2026, how many GPUs has the IndiaAI Mission officially onboarded?",
  });
  assert.equal(triggered, true);
});

test("system prompt injects live runtime year and forbids 2024 cutoff fallback", () => {
  const prompt = buildComegaSystemPrompt({ subjectTitle: "AI Policy" });
  const year = String(new Date().getUTCFullYear());
  assert.ok(prompt.includes(`Year: ${year}`));
  assert.match(prompt, /Never assume a 2024 cutoff/);
});

test("validator downgrades fabricated numbers with [Verified Fact] and [n] citations to [Unverified]", () => {
  const validator = createValidatorSystem();
  const context: SISMWorkingContext = {
    messages: [],
    subjectExcerpt: "",
    studentSnapshot: "",
    references: [],
    charBudgetUsed: 0,
    traceReason: "relevant_history",
  };

  const result = validator.validate(
    {
      body: [
        "[Verified Fact] IndiaAI Mission onboarded 38,313 GPUs [1].",
        "[Verified Fact] Tata Advanced Systems announced a 3nm node in Dholera with ₹1.5 trillion outlay [2].",
      ].join("\n"),
      sources: [
        {
          id: 1,
          title: "PIB IndiaAI 2026",
          url: "https://pib.gov.in/indiaai-2026",
          domain: "pib.gov.in",
          snippet: "IndiaAI Mission boosts AI ecosystem with 38,313 GPUs.",
          favicon: "",
          score: 0.95,
          authorityTier: 1,
        },
        {
          id: 2,
          title: "ISM Dholera",
          url: "https://ism.gov.in/dholera",
          domain: "ism.gov.in",
          snippet: "Tata Dholera fab targets mature 28nm nodes.",
          favicon: "",
          score: 0.9,
          authorityTier: 1,
        },
      ],
      finishReason: "stop",
    },
    context
  );

  assert.equal(result.ok, false);
  const body = result.sanitized?.body || "";
  assert.match(body, /IndiaAI Mission onboarded 38,313 GPUs \[1\]/);
  assert.doesNotMatch(body, /\[Verified Fact\]|\[Unverified\]/);
  assert.doesNotMatch(body, /3nm node in Dholera \[1\]/);
});

test("validator verifies local numerical claims against retrieved local evidence instead of bypassing", () => {
  const validator = createValidatorSystem();
  const context: SISMWorkingContext = {
    messages: [],
    subjectExcerpt: "The programme budgeted ₹10,372 crore for compute.",
    studentSnapshot: "",
    references: [],
    charBudgetUsed: 0,
    traceReason: "relevant_history",
  };

  const supported = validator.validate(
    {
      body: "The programme budgeted ₹10,372 crore for compute.",
      citations: [],
      sources: [],
      finishReason: "stop",
    },
    context
  );

  assert.equal(supported.ok, true);
  assert.equal(supported.sanitized, undefined);

  const unsupported = validator.validate(
    {
      body: "[Verified Fact] The programme budgeted ₹99,999 crore for compute.",
      citations: [],
      sources: [],
      finishReason: "stop",
    },
    context
  );

  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.grounding?.confidence, "low");
  assert.doesNotMatch(unsupported.sanitized?.body || "", /\[Verified Fact\]|\[Unverified\]/);
});

test("sism_trace emits allowExternalResearch, externalSearchQueries, externalChunksCount, topExternalSources, and ungrounded_claim_stripped", async () => {
  let telemetry: SISMTurnTelemetry | undefined;

  const gateway: ProviderGateway = {
    async *stream() {
      yield "[Verified Fact] Tata announced a 3nm fab [1].";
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
          title: "PIB IndiaAI 2026",
          url: "https://pib.gov.in/indiaai-2026",
          domain: "pib.gov.in",
          snippet: "Jitin Prasada: IndiaAI Mission Boosts AI Ecosystem with 38,313 GPUs.",
          favicon: "",
          score: 0.95,
          authorityTier: 1,
        },
      ],
      formattedContext: "",
      analysis: {
        intent: "current_info",
        keyphrases: ["IndiaAI", "GPUs"],
        language: "en",
        tone: "neutral",
        isFollowUp: false,
        resolvedQuestion: "IndiaAI Mission GPUs 2026",
        queries: ["IndiaAI Mission GPUs 2026"],
      },
    }),
  });

  const orchestrator = createSISMOrchestrator({
    gateway,
    knowledge,
    onTelemetry: (t) => {
      telemetry = t;
    },
  });

  const request: SISMRequest = {
    requestId: "req-2026-debug",
    conversationId: "conv-1",
    message: "As of late 2026, how many GPUs has the IndiaAI Mission officially onboarded?",
    history: [],
    effort: "high",
    responseLanguage: "en",
    allowExternalResearch: true,
    allowWebImages: false,
  };

  for await (const _ev of orchestrator.run(request)) {
    // drain
  }

  assert.ok(telemetry);
  assert.equal(telemetry.allowExternalResearch, true);
  assert.ok(telemetry.externalSearchQueries.length >= 1);
  assert.equal(telemetry.externalChunksCount, 1);
  assert.equal(telemetry.topExternalSources[0].url, "https://pib.gov.in/indiaai-2026");
  assert.ok(telemetry.degraded_reasons.includes("ungrounded_claim_stripped"));
});
