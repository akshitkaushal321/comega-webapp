import test from "node:test";
import assert from "node:assert/strict";

import {
  claimReliabilityBoost,
  classifyAuthorityTier,
  classifySourceType,
  evaluateSourceQuality,
  normalizeRecencyScore,
  normalizeWebResults,
  snippetJaccard,
} from "../src/lib/ai/external-search.ts";
import { chunkDocumentText } from "../src/lib/ai/rag/chunker.ts";
import { rankImages } from "../src/lib/sism/image-search.ts";
import {
  createKnowledgeSystem,
  detectEvidenceConflicts,
  selectSubQuestionDiverseSources,
} from "../src/lib/sism/knowledge.ts";
import { createIntelligenceSystem } from "../src/lib/sism/intelligence.ts";
import { createValidatorSystem } from "../src/lib/sism/validator.ts";
import type { ExternalSource, QueryAnalysis, WebImage } from "../src/types/research.ts";
import type {
  ProviderGateway,
  SISMAnalysis,
  SISMGenerationEnvelope,
  SISMMemorySnapshot,
  SISMRequest,
  SISMResponsePlan,
  SISMStyleDirectives,
  SISMWorkingContext,
} from "../src/types/sism.ts";

function makeAnalysis(query: string): QueryAnalysis {
  return {
    resolvedQuestion: query,
    intent: "current_info",
    keyphrases: [query],
    queries: [query],
    language: "en",
    tone: "formal",
    complexity: "complex",
    isFollowUp: false,
  };
}

test("source selection classifies source types, penalizes promotional content, dedupes syndication, and caps single-domain dominance", () => {
  assert.equal(
    classifySourceType("pib.gov.in", "https://pib.gov.in/release", "Official press release", "PIB"),
    "primary_official"
  );
  assert.equal(
    classifySourceType("arxiv.org", "https://arxiv.org/abs/2601.0001", "Preprint paper", "Abstract"),
    "academic_paper"
  );
  assert.equal(
    classifySourceType("docs.python.org", "https://docs.python.org/3/", "Reference docs", "Official"),
    "company_docs"
  );
  assert.equal(
    classifySourceType("medium.com", "https://medium.com/@author/post", "Opinion post", "Opinion"),
    "opinion_blog"
  );
  assert.equal(
    classifySourceType("example.com", "https://example.com/sponsored/deal", "Sponsored webinar", "Buy now"),
    "promotional"
  );

  assert.ok(
    snippetJaccard(
      "IndiaAI Mission has onboarded 38313 GPUs across national clusters in 2026.",
      "IndiaAI Mission onboarded 38313 GPUs across national clusters in 2026."
    ) >= 0.72
  );

  const normalized = normalizeWebResults(
    [
      {
        title: "IndiaAI Mission Official GPU Count",
        url: "https://pib.gov.in/indiaai-2026",
        snippet:
          "Official PIB release confirms 38,313 GPUs onboarded under the IndiaAI Mission in 2026.",
        publishedDate: "2026-08-15",
      },
      {
        title: "Syndicated copy of PIB release",
        url: "https://news-mirror.example/indiaai-copy",
        snippet:
          "Official PIB release confirms 38,313 GPUs onboarded under the IndiaAI Mission in 2026.",
        publishedDate: "2026-08-16",
      },
      {
        title: "Sponsored AI Cloud Promo",
        url: "https://promo.example/sponsored/gpu-deal",
        snippet: "Sponsored deal: buy cheap GPUs today with our limited offer.",
      },
      {
        title: "PIB Followup 1",
        url: "https://pib.gov.in/followup-1",
        snippet: "MeitY allocates ₹10,372 crore for compute and foundational models.",
      },
      {
        title: "PIB Followup 2",
        url: "https://pib.gov.in/followup-2",
        snippet: "Additional C-DAC centers expand PARAM capacity in Pune and Bengaluru.",
      },
    ],
    makeAnalysis("IndiaAI Mission GPUs onboarded 2026"),
    4
  );

  // Syndicated near-duplicate should be dropped
  assert.equal(
    normalized.some((s) => s.domain === "news-mirror.example"),
    false
  );
  // Single-domain cap (<= 2 for limit > 3) should keep at most 2 pib.gov.in results
  assert.ok(normalized.filter((s) => s.domain === "pib.gov.in").length <= 2);
  // Primary official PIB release should outrank promotional content
  assert.equal(normalized[0]?.sourceType, "primary_official");
});

test("source quality axes are normalized onto comparable scales before composite scoring", () => {
  const official = evaluateSourceQuality({
    authorityTier: 1,
    sourceType: "primary_official",
    title: "PIB Official Release",
    snippet: "Official release confirms 38,313 GPUs onboarded under the IndiaAI Mission.",
    publishedDate: "2026-08-15",
    keyphrases: ["IndiaAI", "GPUs"],
    timeSensitive: true,
    now: new Date("2026-12-02T00:00:00Z"),
  });
  const blog = evaluateSourceQuality({
    authorityTier: 3,
    sourceType: "opinion_blog",
    title: "GPU Thoughts Blog",
    snippet: "Some thoughts about graphics cards, frames and rendering quality.",
    keyphrases: ["GPU", "frames"],
    now: new Date("2026-12-02T00:00:00Z"),
  });

  // Every axis is normalized into [0, 1] before the composite is computed.
  assert.ok(official.authority >= 0 && official.authority <= 1);
  assert.ok(official.reliability >= 0 && official.reliability <= 1);
  assert.ok(official.relevance >= 0 && official.relevance <= 1);
  assert.ok(official.recency >= 0 && official.recency <= 1);
  assert.ok(official.qualityScore >= 0 && official.qualityScore <= 1);
  assert.ok(official.authority > blog.authority);
  assert.ok(official.reliability > blog.reliability);
  assert.ok(official.qualityScore > blog.qualityScore);

  // Missing publication metadata degrades to a neutral recency instead of failing.
  const noDate = evaluateSourceQuality({
    authorityTier: 2,
    sourceType: "secondary_press",
    title: "Press Report",
    snippet: "Report on the national GPU program.",
    keyphrases: [],
  });
  assert.equal(noDate.recency, 0.5);
  assert.equal(normalizeRecencyScore(undefined, false), 0.5);
});

test("source selection ranks authoritative evidence-backed sources above weakly credible ones and rejects promotional content", () => {
  const ranked = normalizeWebResults(
    [
      {
        title: "GPU Enthusiast Blog",
        url: "https://random-blog.example/gpu",
        snippet: "Graphics frames look nice on the GPU.",
        publishedDate: "2026-01-10",
      },
      {
        title: "Official GPU Specification",
        url: "https://docs.example-org.com/gpu/specification",
        snippet: "Official specification published by the standards body: GPU throughput baseline is 10 TFLOPS.",
        publishedDate: "2026-09-20",
      },
    ],
    makeAnalysis("GPU specification throughput baseline"),
    4
  );

  // Authoritative official documentation outranks the weakly credible blog,
  // and the composite is driven by normalized quality axes.
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0]?.authorityTier, 1);
  assert.equal(ranked[0]?.sourceType, "company_docs");
  assert.ok(ranked[0]?.score > ranked[1]?.score);

  const promotional = normalizeWebResults(
    [
      {
        title: "GPU Deal Newsletter",
        url: "https://promo.example/gpu-deal",
        snippet: "Buy now: cheap GPUs with a limited time offer for students.",
      },
    ],
    makeAnalysis("GPU deals"),
    4
  );
  assert.deepEqual(promotional, []);
});

test("chunker preserves contextual section heading and knowledge selects sub-question-diverse sources & detects numerical conflicts", () => {
  const chunks = chunkDocumentText(
    "# Semiconductor Policy\n\nTata Electronics is building a 28nm fab in Dholera with ₹91,000 crore outlay.\n\n## Compute Expansion\n\nIndiaAI Mission reached 38,313 GPUs in 2026.",
    "doc-1",
    "subj-1",
    1,
    { chunkSize: 120, chunkOverlap: 20, minChunkLength: 20 }
  );
  assert.ok(chunks.length >= 1);
  assert.ok(chunks[0]?.contextualContent?.startsWith("[Section:"));

  const entityA1: ExternalSource = {
    id: 1,
    title: "IndiaAI GPU update A",
    url: "https://pib.gov.in/a1",
    domain: "pib.gov.in",
    favicon: "",
    snippet: "IndiaAI Mission onboarded 38,313 GPUs.",
    authorityTier: 1,
    sourceType: "primary_official",
    score: 0.95,
  };
  const entityA2: ExternalSource = {
    id: 2,
    title: "IndiaAI GPU older report",
    url: "https://reuters.com/a2",
    domain: "reuters.com",
    favicon: "",
    snippet: "Earlier IndiaAI Mission tender covered 18,000 GPUs.",
    authorityTier: 2,
    sourceType: "secondary_press",
    score: 0.9,
  };
  const entityB1: ExternalSource = {
    id: 3,
    title: "Tata Dholera Fab Specs",
    url: "https://ism.gov.in/b1",
    domain: "ism.gov.in",
    favicon: "",
    snippet: "Tata Electronics Dholera fab targets 28nm mature nodes.",
    authorityTier: 1,
    sourceType: "primary_official",
    score: 0.65,
  };

  const subQueries = [
    { entity: "IndiaAI Mission", query: "IndiaAI Mission GPUs", anchorTerms: ["indiaai", "gpu"] },
    { entity: "Tata Dholera", query: "Tata Dholera fab node", anchorTerms: ["dholera", "tata"] },
  ];

  const selected = selectSubQuestionDiverseSources(
    [entityA1, entityA2, entityB1],
    [],
    subQueries,
    2
  );
  // Even with limit=2, entityB1 must not be starved by entityA2
  assert.equal(selected.length, 2);
  assert.ok(selected.some((s) => s.url === entityB1.url));

  const conflicts = detectEvidenceConflicts([entityA1, entityA2], subQueries);
  assert.ok(conflicts.length >= 1);
  assert.ok(conflicts[0]?.claims.some((c) => c.value.includes("38,313")));
  assert.ok(conflicts[0]?.claims.some((c) => c.value.includes("18,000")));
});

test("intelligence prompt includes source metadata, conflict reconciliation directive, and synthesis rules", async () => {
  let capturedSystem = "";
  const gateway: ProviderGateway = {
    async *stream(input) {
      capturedSystem = input.systemInstruction;
      yield "IndiaAI Mission onboarded 38,313 GPUs [1], up from the 18,000 GPU initial target [2].";
      return { finishReason: "stop", model: "mock-model" };
    },
  };

  const intelligence = createIntelligenceSystem();
  const request: SISMRequest = {
    requestId: "req-upgrade-test",
    conversationId: "conv-upgrade-test",
    message: "Compare IndiaAI GPU counts",
    history: [],
    effort: "medium",
    responseLanguage: "en",
    allowExternalResearch: true,
  };
  const analysis: SISMAnalysis = {
    ...makeAnalysis("Compare IndiaAI GPU counts"),
    script: "latin",
    requestKind: "research",
    routeClass: "DEEP_COMPARATIVE_ANALYSIS",
    queries: ["Compare IndiaAI GPU counts"],
    followUpKind: undefined,
    ambiguousFollowUp: false,
    effort: "medium",
    ambiguity: false,
    confidence: 0.9,
  };
  const workingContext: SISMWorkingContext = {
    messages: [{ role: "user", content: "Compare IndiaAI GPU counts" }],
    subjectExcerpt: "",
    studentSnapshot: "",
    references: [],
    charBudgetUsed: 0,
    traceReason: "test",
    contextSummary: "",
    ambiguous: false,
  };
  const memory: SISMMemorySnapshot = {
    summaries: [],
    consentedFacts: [],
    preferences: { tone: "formal", depth: "deep" },
  };
  const plan: SISMResponsePlan = {
    sections: ["direct_answer", "reasoning"],
    formatFlags: {},
    depth: "thorough",
    maxOutputTokens: 1024,
  };
  const style: SISMStyleDirectives = {
    tone: "formal",
    register: "en",
    emojiLevel: "none",
    verbosity: "detailed",
    restrictions: [],
  };

  const gen = intelligence.generate({
    request,
    analysis,
    context: workingContext,
    memory,
    evidence: {
      evidence: [],
      sources: [
        {
          id: 1,
          title: "PIB IndiaAI 2026",
          url: "https://pib.gov.in/1",
          domain: "pib.gov.in",
          favicon: "",
          score: 0.95,
          snippet: "IndiaAI Mission onboarded 38,313 GPUs in 2026.",
          authorityTier: 1,
          sourceType: "primary_official",
          publishedDate: "2026-08-15",
        },
        {
          id: 2,
          title: "Reuters 2025",
          url: "https://reuters.com/2",
          domain: "reuters.com",
          favicon: "",
          score: 0.85,
          snippet: "Initial tender targeted 18,000 GPUs.",
          authorityTier: 2,
          sourceType: "secondary_press",
          publishedDate: "2025-03-10",
        },
      ],
      conflicts: [
        {
          entity: "IndiaAI Mission",
          unit: "gpus",
          claims: [
            { sourceId: 1, value: "38,313 gpus", publishedDate: "2026-08-15", authorityTier: 1 },
            { sourceId: 2, value: "18,000 gpus", publishedDate: "2025-03-10", authorityTier: 2 },
          ],
        },
      ],
    },
    plan,
    style,
    gateway,
  });

  // Drain async generator
  while (!(await gen.next()).done) {
    // consume streamed chunks
  }

  assert.match(capturedSystem, /\[Tier 1 · primary_official · 2026-08-15\]/);
  assert.match(capturedSystem, /CONFLICTING EVIDENCE DETECTED/);
  assert.match(capturedSystem, /SYNTHESIS RULES/);
});

test("validator re-anchors misattributed citations, downgrades fabricated claims, and preserves code blocks", () => {
  const validator = createValidatorSystem();
  const sources: ExternalSource[] = [
    {
      id: 1,
      title: "PIB IndiaAI",
      url: "https://pib.gov.in/1",
      domain: "pib.gov.in",
      favicon: "",
      score: 0.95,
      snippet: "IndiaAI Mission onboarded 38,313 GPUs in 2026.",
      authorityTier: 1,
      sourceType: "primary_official",
    },
    {
      id: 2,
      title: "ISM Dholera",
      url: "https://ism.gov.in/2",
      domain: "ism.gov.in",
      favicon: "",
      score: 0.9,
      snippet: "Tata Dholera fab uses a 28nm process node.",
      authorityTier: 1,
      sourceType: "primary_official",
    },
  ];

  const envelope: SISMGenerationEnvelope = {
    body: [
      "[Verified Fact] IndiaAI Mission onboarded 38,313 GPUs [2].",
      "[Verified Fact] Tata Dholera announced a 3nm node [1].",
      "```python\nparts = [10, 20]\nprint(parts[0], parts[1])\n```",
    ].join("\n"),
    citations: [],
    sources,
    finishReason: "stop",
    grounding: {
      confidence: "high",
      unsupportedCount: 0,
      unsupportedSentences: [],
      numericalClaimsFlagged: 0,
    },
  };

  const result = validator.validate(envelope, {
    messages: [{ role: "user", content: "Check IndiaAI GPUs and Tata Dholera" }],
    subjectExcerpt: "",
    studentSnapshot: "",
    references: [],
    charBudgetUsed: 0,
    traceReason: "test",
    contextSummary: "",
    ambiguous: false,
  });

  assert.equal(result.ok, false);
  const sanitizedBody = result.sanitized?.body ?? "";
  // Misattributed [2] for 38,313 GPUs should be re-anchored to [1]
  assert.match(sanitizedBody, /38,313 GPUs \[1\]/);
  // Fabricated 3nm node should have its citation and status tags stripped cleanly
  assert.doesNotMatch(sanitizedBody, /\[Verified Fact\]|\[Unverified\]/);
  assert.doesNotMatch(sanitizedBody, /3nm node \[1\]/);
  // Fenced code block array indexing must remain untouched
  assert.match(sanitizedBody, /print\(parts\[0\], parts\[1\]\)/);
});

test("source ranking boosts official company docs, research papers, and claim-level reliability over speculative blogs", () => {
  assert.equal(classifyAuthorityTier("nvidia.com"), 1);
  assert.equal(classifyAuthorityTier("ieee.org"), 1);
  assert.equal(classifyAuthorityTier("docs.aws.amazon.com"), 1);
  assert.equal(classifyAuthorityTier("reuters.com"), 2);
  assert.equal(classifyAuthorityTier("random-tech-blog.example"), 3);

  assert.ok(
    claimReliabilityBoost(
      "NVIDIA Blackwell Architecture Specification",
      "Published specification: GB200 NVLink bandwidth is 1.8 TB/s per GPU.",
      "company_docs"
    ) >
      claimReliabilityBoost(
        "Top 10 rumored Blackwell leaks",
        "Rumored and unconfirmed leak might be faster.",
        "opinion_blog"
      )
  );

  const ranked = normalizeWebResults(
    [
      {
        title: "Top 10 rumored Blackwell leaks",
        url: "https://medium.com/@leaker/blackwell-rumor",
        snippet: "Rumored and allegedly unconfirmed Blackwell GPU specs might be huge.",
        publishedDate: "2026-06-01",
      },
      {
        title: "NVIDIA Blackwell Architecture Whitepaper",
        url: "https://nvidia.com/en-us/data-center/technologies/blackwell-architecture/",
        snippet: "Official specification: Blackwell GB200 delivers 1.8 TB/s NVLink bandwidth per GPU.",
        publishedDate: "2026-05-15",
      },
    ],
    makeAnalysis("NVIDIA Blackwell GB200 NVLink specification"),
    4
  );

  assert.equal(ranked[0]?.domain, "nvidia.com");
  assert.equal(ranked[0]?.authorityTier, 1);
});

test("knowledge system triggers primary-source verification retry when initial web sources are Tier-3 only", async () => {
  let callCount = 0;
  const mockAnalysis = makeAnalysis("Explain CUDA warp execution specification");
  const knowledge = createKnowledgeSystem({
    retrieveChunks: async () => ({
      formattedContext: "",
      matchedChunks: [],
      sourceCitations: [],
    }),
    searchExternal: async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          sources: [
            {
              id: 1,
              title: "Random Blog on CUDA Warp",
              url: "https://random-blog.example/cuda",
              domain: "random-blog.example",
              favicon: "",
              score: 0.7,
              authorityTier: 3,
              sourceType: "opinion_blog",
              snippet: "CUDA warps execute 32 threads.",
            },
          ],
          formattedContext: "",
          analysis: mockAnalysis,
        };
      }
      return {
        sources: [
          {
            id: 1,
            title: "NVIDIA CUDA C++ Programming Guide",
            url: "https://docs.nvidia.com/cuda/cuda-c-programming-guide/",
            domain: "docs.nvidia.com",
            favicon: "",
            score: 0.96,
            authorityTier: 1,
            sourceType: "company_docs",
            snippet: "Official specification: A warp is a group of 32 threads executed in SIMT lockstep.",
          },
        ],
        formattedContext: "",
        analysis: mockAnalysis,
      };
    },
  });

  const bundle = await knowledge.retrieve({
    analysis: {
      ...mockAnalysis,
      script: "latin",
      requestKind: "research",
      routeClass: "FACT_CHECK",
      ambiguity: false,
      confidence: 0.9,
      decomposedSubQueries: [
        { entity: "CUDA warp", query: "CUDA warp execution", anchorTerms: ["cuda", "warp"] },
      ],
    },
    subjectContext: { subjectId: "cuda-1", subjectTitle: "GPU Architecture", files: [] },
    allowWeb: true,
    effort: "medium",
    evidenceBudget: 4000,
  });

  assert.equal(callCount, 2);
  assert.equal(bundle.retryTriggered, true);
  assert.ok(bundle.sources.some((s) => s.domain === "docs.nvidia.com"));
  assert.ok((bundle.tier1SourceRatio ?? 0) > 0);
});

test("validator verifies non-numeric technical claims against cited sources and downgrades unsupported claims", () => {
  const validator = createValidatorSystem();
  const sources: ExternalSource[] = [
    {
      id: 1,
      title: "NVIDIA Blackwell Whitepaper",
      url: "https://nvidia.com/blackwell",
      domain: "nvidia.com",
      favicon: "",
      score: 0.95,
      authorityTier: 1,
      sourceType: "company_docs",
      snippet: "Blackwell architecture uses fifth-generation NVLink interconnect and decompression engine.",
    },
    {
      id: 2,
      title: "Python 3.14 Docs",
      url: "https://docs.python.org/3/whatsnew/3.14.html",
      domain: "docs.python.org",
      favicon: "",
      score: 0.94,
      authorityTier: 1,
      sourceType: "company_docs",
      snippet: "Python 3.14 continues optional free-threaded PEP 703 builds without Python 4.0.",
    },
  ];

  const result = validator.validate(
    {
      body: [
        "[Verified Fact] Blackwell architecture uses fifth-generation NVLink interconnect and decompression engine [2].",
        "[Verified Fact] Quantum hyper-photon fabric replaces copper traces completely [1].",
      ].join("\n"),
      citations: [],
      sources,
      finishReason: "stop",
    },
    {
      messages: [{ role: "user", content: "Verify Blackwell specs" }],
      subjectExcerpt: "",
      studentSnapshot: "",
      references: [],
      charBudgetUsed: 0,
      traceReason: "test",
    }
  );

  const cleanBody = result.sanitized?.body ?? "";
  assert.match(cleanBody, /NVLink interconnect and decompression engine \[1\]/);
  assert.doesNotMatch(cleanBody, /\[Verified Fact\]|\[Unverified\]/);
  assert.doesNotMatch(cleanBody, /Quantum hyper-photon fabric.*\[1\]/);
});

test("normalizeWebResults enforces >=50% official/primary sources when 6 relevant sources exist without adding irrelevant ones", () => {
  const results = normalizeWebResults(
    [
      {
        title: "Reuters AI Compute Report",
        url: "https://reuters.com/tech/ai-compute-1",
        snippet: "IndiaAI Mission compute clusters expand in 2026.",
      },
      {
        title: "Bloomberg AI Hardware",
        url: "https://bloomberg.com/news/ai-compute-2",
        snippet: "IndiaAI Mission compute tenders grow rapidly in 2026.",
      },
      {
        title: "FT AI Infrastructure",
        url: "https://ft.com/content/ai-compute-3",
        snippet: "IndiaAI Mission compute investment accelerates in 2026.",
      },
      {
        title: "The Hindu AI Report",
        url: "https://thehindu.com/sci-tech/ai-compute-4",
        snippet: "IndiaAI Mission compute deployment continues across labs.",
      },
      {
        title: "PIB Official IndiaAI Release",
        url: "https://pib.gov.in/indiaai-official",
        snippet: "IndiaAI Mission onboarded 38,313 GPUs for national compute.",
      },
      {
        title: "MeitY IndiaAI Specification",
        url: "https://meity.gov.in/indiaai-spec",
        snippet: "MeitY IndiaAI Mission official compute portal allocation.",
      },
      {
        title: "Stanford HAI AI Index",
        url: "https://hai.stanford.edu/indiaai-compute",
        snippet: "Stanford HAI tracks IndiaAI Mission compute growth.",
      },
      {
        title: "Unrelated Official Agriculture Notice",
        url: "https://pib.gov.in/agriculture-wheat",
        snippet: "Annual wheat harvest procurement numbers.",
      },
    ],
    makeAnalysis("IndiaAI Mission compute 2026"),
    6
  );

  assert.equal(results.length, 6);
  const officialCount = results.filter(
    (s) =>
      s.authorityTier === 1 ||
      s.sourceType === "primary_official" ||
      s.sourceType === "academic_paper" ||
      s.sourceType === "company_docs"
  ).length;
  assert.ok(officialCount >= 3, `Expected >=3 official sources, got ${officialCount}`);
  assert.equal(
    results.some((s) => s.url.includes("agriculture-wheat")),
    false
  );
});

test("validator keeps all retrieved sources, cited first and renumbered, so uncited relevant sources are not discarded", () => {
  const validator = createValidatorSystem();
  const sources: ExternalSource[] = [
    {
      id: 1,
      title: "Unused Source A",
      url: "https://example.com/a",
      domain: "example.com",
      favicon: "",
      score: 0.8,
      authorityTier: 2,
      snippet: "Background details.",
    },
    {
      id: 2,
      title: "PIB Official",
      url: "https://pib.gov.in/2",
      domain: "pib.gov.in",
      favicon: "",
      score: 0.95,
      authorityTier: 1,
      snippet: "IndiaAI Mission onboarded 38,313 GPUs.",
    },
    {
      id: 3,
      title: "Unused Source C",
      url: "https://example.com/c",
      domain: "example.com",
      favicon: "",
      score: 0.7,
      authorityTier: 2,
      snippet: "Other details.",
    },
    {
      id: 4,
      title: "ISM Dholera",
      url: "https://ism.gov.in/4",
      domain: "ism.gov.in",
      favicon: "",
      score: 0.9,
      authorityTier: 1,
      snippet: "Dholera fab uses a 28nm node.",
    },
  ];

  const result = validator.validate(
    {
      body: "IndiaAI onboarded 38,313 GPUs [2], while Dholera targets 28nm [4].",
      citations: [],
      sources,
      finishReason: "stop",
    },
    {
      messages: [],
      subjectExcerpt: "",
      studentSnapshot: "",
      references: [],
      charBudgetUsed: 0,
      traceReason: "test",
    }
  );

  assert.equal(result.sanitized?.sources?.length, 4);
  assert.deepEqual(
    result.sanitized?.sources?.map((s) => ({ id: s.id, url: s.url })),
    [
      { id: 1, url: "https://pib.gov.in/2" },
      { id: 2, url: "https://ism.gov.in/4" },
      { id: 3, url: "https://example.com/a" },
      { id: 4, url: "https://example.com/c" },
    ]
  );
  assert.equal(
    result.sanitized?.body,
    "IndiaAI onboarded 38,313 GPUs [1], while Dholera targets 28nm [2]."
  );
});

test("image retrieval prioritizes exact subjects and official images over generic blogs", () => {
  const images: WebImage[] = [
    {
      id: "img-1",
      url: "https://medium.com/images/blackwell-post-diagram.png",
      title: "NVIDIA Blackwell opinion post",
      source: "medium.com",
      pageUrl: "https://medium.com/@blog/blackwell",
    },
    {
      id: "img-2",
      url: "https://nvidia.com/content/dam/nvidia-blackwell-architecture-diagram.png",
      title: "NVIDIA Blackwell Architecture Diagram",
      source: "nvidia.com",
      pageUrl: "https://nvidia.com/en-us/data-center/technologies/blackwell-architecture/",
    },
  ];

  const ranked = rankImages(images, ["nvidia", "blackwell", "architecture"], [], "technical", "high");
  assert.equal(ranked[0]?.source, "nvidia.com");
});
