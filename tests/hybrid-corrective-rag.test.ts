import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeReciprocalRankFusion,
  postRerankHybridChunks,
} from "../src/lib/ai/rag/retriever.ts";
import {
  expandSearchQueries,
  isTimeSensitiveQuery,
  normalizeWebResults,
  shouldTriggerExternalResearch,
} from "../src/lib/ai/external-search.ts";
import { createKnowledgeSystem } from "../src/lib/sism/knowledge.ts";
import { createValidatorSystem } from "../src/lib/sism/validator.ts";
import type { QueryAnalysis } from "../src/types/research.ts";
import type { SISMAnalysis, SISMWorkingContext } from "../src/types/sism.ts";

function makeAnalysis(overrides: Partial<SISMAnalysis> = {}): SISMAnalysis {
  return {
    language: "en",
    script: "latin",
    tone: "neutral",
    intent: "definition",
    keyphrases: ["CUDA", "parallel", "GPU"],
    isFollowUp: false,
    resolvedQuestion: "Explain CUDA parallel computing",
    queries: ["CUDA parallel computing"],
    requestKind: "research",
    ambiguity: false,
    confidence: 0.85,
    ...overrides,
  };
}

test("Phase 2: RRF fuses exact-acronym FTS and semantic pgvector rankings with deduplication", () => {
  const semantic = [
    {
      chunkId: "c1",
      documentId: "d1",
      documentTitle: "GPU Architecture",
      content: "Graphics processors execute thousands of lightweight threads in parallel.",
      pageNumber: 3,
      similarity: 0.89,
    },
    {
      chunkId: "c2",
      documentId: "d1",
      documentTitle: "GPU Architecture",
      content: "CUDA is NVIDIA's parallel computing platform and programming model.",
      pageNumber: 5,
      similarity: 0.82,
      sectionHeading: "CUDA Overview",
    },
  ];

  const fts = [
    {
      chunkId: "c2",
      documentId: "d1",
      documentTitle: "GPU Architecture",
      content: "CUDA is NVIDIA's parallel computing platform and programming model.",
      pageNumber: 5,
      similarity: 0.82,
      ftsRank: 0.95,
      sectionHeading: "CUDA Overview",
    },
    {
      chunkId: "c2-dup",
      documentId: "d2",
      documentTitle: "GPU Architecture Copy",
      content: "CUDA is NVIDIA's parallel computing platform and programming model.",
      pageNumber: 5,
      similarity: 0.78,
      ftsRank: 0.7,
    },
  ];

  const fused = computeReciprocalRankFusion(semantic, fts, { k: 60, limit: 6 });
  assert.equal(fused[0].chunkId, "c2");
  assert.ok((fused[0].rrfScore ?? 0) > (fused[1].rrfScore ?? 0));

  const reranked = postRerankHybridChunks(fused, "What is CUDA?", 4);
  assert.equal(reranked.filter((c) => c.content.startsWith("CUDA is NVIDIA")).length, 1);
});

test("post-rerank normalizes scores onto one axis and applies meaningful authority boost", () => {
  const chunks = [
    {
      chunkId: "plain",
      documentId: "d1",
      documentTitle: "Biology Notes",
      content: "The cell membrane transports ions across the membrane.",
      pageNumber: 3,
      similarity: 0.8,
      rrfScore: 0.016,
    },
    {
      chunkId: "official",
      documentId: "d2",
      documentTitle: "Official Cell Biology Specification",
      content: "The cell membrane transports ions across the membrane via protein pumps.",
      pageNumber: 3,
      similarity: 0.8,
      rrfScore: 0.016,
    },
  ];

  const reranked = postRerankHybridChunks(chunks, "cell membrane transport specification", 2);
  assert.equal(reranked.length, 2);
  // Equal relevance, but the authoritative document title outranks the plain notes chunk.
  assert.equal(reranked[0].chunkId, "official");
});

test("Phase 3a: static syllabus query stays on internal hybrid RAG without web search", () => {
  const trigger = shouldTriggerExternalResearch({
    useExternalResearch: true,
    requestKind: "research",
    intent: "definition",
    question: "Explain Newton's second law of motion from my physics notes",
  });
  assert.equal(trigger, false);
});

test("Phase 3b: current-events query triggers web search, expands with current year, and dedupes URLs", () => {
  const question = "What is the latest CUDA release in 2026?";
  assert.equal(isTimeSensitiveQuery(question), true);
  assert.equal(
    shouldTriggerExternalResearch({
      useExternalResearch: true,
      requestKind: "research",
      intent: "current_info",
      question,
    }),
    true
  );

  const queryAnalysis: QueryAnalysis = {
    intent: "current_info",
    keyphrases: ["CUDA", "release"],
    language: "en",
    tone: "neutral",
    isFollowUp: false,
    resolvedQuestion: "What is the latest CUDA release?",
    queries: ["latest CUDA release"],
  };

  const expanded = expandSearchQueries(
    "What is the latest CUDA release?",
    queryAnalysis,
    "GPU Computing",
    new Date("2026-12-01T00:00:00Z")
  );
  assert.ok(expanded.length >= 2);
  assert.ok(expanded.some((q) => q.includes("2026")));

  const normalized = normalizeWebResults(
    [
      {
        title: "NVIDIA CUDA Toolkit Release Notes",
        url: "https://docs.nvidia.com/cuda/release-notes/?utm_source=test",
        snippet: "Latest CUDA release adds new compiler optimizations.",
        publishedDate: "2026-10-01",
      },
      {
        title: "NVIDIA CUDA Toolkit Release Notes Duplicate",
        url: "https://docs.nvidia.com/cuda/release-notes/#top",
        snippet: "Latest CUDA release adds new compiler optimizations.",
        publishedDate: "2026-10-01",
      },
      {
        title: "Old CUDA 9 Release",
        url: "https://example.org/cuda-9",
        snippet: "CUDA release notes from 2017.",
        publishedDate: "2017-09-01",
      },
    ],
    queryAnalysis,
    4,
    true,
    new Date("2026-12-01T00:00:00Z")
  );

  // Duplicate canonical URL removed; recent result outranks stale 2017 result
  assert.equal(normalized.filter((s) => s.url.includes("docs.nvidia.com")).length, 1);
  assert.equal(normalized[0].domain, "docs.nvidia.com");
});

test("Phase 3c: assessment and flashcards routes preserve unconditional researchExternal calls", () => {
  const assessmentRoute = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/assessment/generate/route.ts"),
    "utf8"
  );
  const flashcardsRoute = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/flashcards/generate/route.ts"),
    "utf8"
  );
  assert.match(assessmentRoute, /researchExternal\(/);
  assert.match(flashcardsRoute, /researchExternal\(/);
});

test("Phase 4a: empty/low-score retrieval triggers deterministic corrective RAG fallback", async () => {
  let webCalled = 0;
  const knowledge = createKnowledgeSystem({
    retrieveChunks: async () => ({
      formattedContext: "",
      matchedChunks: [],
      sourceCitations: [],
    }),
    searchExternal: async () => {
      webCalled += 1;
      return {
        sources: [
          {
            id: 1,
            title: "MIT OpenCourseWare: Thermodynamics",
            url: "https://ocw.mit.edu/thermo",
            domain: "ocw.mit.edu",
            snippet: "Entropy measures energy dispersal in a thermodynamic system.",
            favicon: "",
            score: 0.9,
          },
        ],
        formattedContext: "",
        analysis: {
          intent: "definition",
          keyphrases: ["entropy"],
          language: "en",
          tone: "neutral",
          isFollowUp: false,
          resolvedQuestion: "What is entropy?",
          queries: ["entropy"],
        },
      };
    },
  });

  const bundle = await knowledge.retrieve({
    analysis: makeAnalysis({
      keyphrases: ["entropy"],
      resolvedQuestion: "What is entropy?",
      queries: ["entropy"],
    }),
    subjectContext: { subjectId: "phys-1", subjectTitle: "Physics", files: [] },
    allowWeb: true,
    effort: "medium",
    evidenceBudget: 2400,
  });

  assert.equal(webCalled, 1);
  assert.equal(bundle.sources.length, 1);
  assert.equal(bundle.evidence.some((e) => e.kind === "web"), true);
});

test("Phase 4b: validator catches unsupported numerical claims via getUnsupportedSentences", () => {
  const validator = createValidatorSystem();
  const context: SISMWorkingContext = {
    messages: [],
    subjectExcerpt: "",
    studentSnapshot: "",
    references: [],
    charBudgetUsed: 0,
    traceReason: "degraded",
    degraded: "knowledge_unavailable",
  };

  const result = validator.validate(
    {
      body: "Global solar capacity grew by 42.5% in 2025 across major regions without any cited source.",
      sources: [
        {
          id: 1,
          title: "Solar Report",
          url: "https://example.org/solar",
          domain: "example.org",
          snippet: "Solar energy adoption continues to rise.",
          favicon: "",
          score: 0.8,
        },
      ],
      finishReason: "stop",
    },
    context
  );

  assert.equal(result.ok, false);
  assert.ok(result.violations.some((v) => v.kind === "citation"));
  assert.equal(result.grounding?.confidence, "low");
  assert.equal(result.grounding?.numericalClaimsFlagged, 1);
  assert.match(result.sanitized?.body || "", /verify critical numbers/i);
});
