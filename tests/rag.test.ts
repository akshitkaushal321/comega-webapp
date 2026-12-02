import test from "node:test";
import assert from "node:assert/strict";
import { chunkDocumentText } from "../src/lib/ai/rag/chunker.ts";
import { rerankChunks, keywordOverlap } from "../src/lib/ai/rag/retriever.ts";
import { createResponseArchitectureSystem } from "../src/lib/sism/planner.ts";
import { createIntelligenceSystem } from "../src/lib/sism/intelligence.ts";
import { createKnowledgeSystem } from "../src/lib/sism/knowledge.ts";
import { analyseQuestion } from "../src/lib/ai/nlp.ts";
import { EFFORT_PROFILES } from "../src/lib/ai/effort.ts";
import type {
  IntelligenceSystem,
  KnowledgeSystem,
  ProviderGateway,
  SISMAnalysis,
  SISMEvidenceBundle,
  SISMGenerationEnvelope,
  SISMImageBundle,
  SISMRequest,
  SISMResponsePlan,
  SISMStyleDirectives,
  SISMWorkingContext,
  SISMMemorySnapshot,
} from "../src/types/sism.ts";

/* ─── Document processing · chunking ─────────────────────────────────────── */

test("chunker preserves markdown headings as chunk metadata", () => {
  const chunks = chunkDocumentText(
    "# Introduction\n\nPhotosynthesis is the process by which plants convert light into chemical energy using chloroplasts.",
    "doc-1",
    "bio",
    1,
    { chunkSize: 800 }
  );
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].metadata?.sectionHeading, "Introduction");
  assert.equal(
    chunks[0].content,
    "Photosynthesis is the process by which plants convert light into chemical energy using chloroplasts."
  );
});

test("chunker skips heading-only documents", () => {
  const chunks = chunkDocumentText("# Chapter 3\n\n", "doc-1", "bio");
  assert.equal(chunks.length, 0);
});

test("chunker splits long documents into bounded sentence chunks", () => {
  const text = "Mitochondria produces energy for the cell. ".repeat(40);
  const chunks = chunkDocumentText(text, "doc-1", "bio", 1, {
    chunkSize: 400,
    chunkOverlap: 60,
    minChunkLength: 20,
  });
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.content.length <= 400));
  assert.ok(chunks.every((chunk) => chunk.content.trim().length >= 20));
});

/* ─── Retrieval accuracy · hybrid reranking ───────────────────────────────── */

test("rerank keeps only chunks that actually match the question", () => {
  const chunks = [
    {
      chunkId: "c1",
      documentId: "doc-1",
      documentTitle: "Biology Notes",
      content: "The mitochondria produces energy for the cell.",
      pageNumber: 1,
      similarity: 0.2,
    },
    {
      chunkId: "c2",
      documentId: "doc-1",
      documentTitle: "Biology Notes",
      content: "Photosynthesis converts sunlight into chemical energy.",
      pageNumber: 2,
      similarity: 0.55,
    },
  ];
  const ranked = rerankChunks(chunks, "photosynthesis chloroplasts", 4, 0.5);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].chunkId, "c2");
});

test("rerank falls back to keyword relevance when vector scores miss the threshold", () => {
  const relevant = [
    {
      chunkId: "k1",
      documentId: "doc-1",
      documentTitle: "Biology Notes",
      content: "Photosynthesis converts solar energy into sugar for the plant.",
      pageNumber: 2,
      similarity: 0.1,
    },
  ];
  const kept = rerankChunks(relevant, "photosynthesis solar energy", 4, 0.5);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].chunkId, "k1");
});

test("rerank rejects chunks with no topical overlap", () => {
  const chunks = [
    {
      chunkId: "c1",
      documentId: "doc-1",
      documentTitle: "Biology Notes",
      content: "The mitochondria produces energy for the cell.",
      pageNumber: 1,
      similarity: 0.2,
    },
  ];
  assert.deepEqual(rerankChunks(chunks, "photosynthesis", 4, 0.5), []);
  assert.ok(keywordOverlap("photosynthesis", "the mitochondria produces energy") < 0.5);
});

test("keyword fallback ignores weak sources below the topical overlap floor", () => {
  const chunks = [
    {
      chunkId: "weak",
      documentId: "doc-1",
      documentTitle: "Biology Notes",
      content: "Plant cells perform photosynthesis.",
      pageNumber: 1,
      similarity: 0.05,
    },
    {
      chunkId: "good",
      documentId: "doc-1",
      documentTitle: "Biology Notes",
      content: "Photosynthesis solar energy teaching basics.",
      pageNumber: 2,
      similarity: 0.05,
    },
  ];
  const kept = rerankChunks(
    chunks,
    "photosynthesis solar energy storage chloroplast conversion teaching",
    4,
    0.5
  );
  assert.equal(kept.length, 1);
  assert.equal(kept[0].chunkId, "good");
});

/* ─── Multi-step reasoning · planner sub-questions ───────────────────────── */

test("planner derives sub-questions for complex questions only", () => {
  const planner = createResponseArchitectureSystem();
  const complexAnalysis: SISMAnalysis = {
    ...analyseQuestion(
      "Compare neural networks and decision trees, explain how they work and analyse the trade-offs",
      "",
      [],
      [],
      "high"
    ),
    script: "latin",
    requestKind: "research",
    ambiguity: false,
    confidence: 0.8,
  };
  const plan = planner.plan({
    analysis: complexAnalysis,
    evidence: { evidence: [], sources: [] },
    effort: "high",
  });
  assert.equal(complexAnalysis.complexity, "complex");
  assert.ok((plan.subQuestions?.length || 0) > 0, "complex question should plan sub-questions");

  const simplePlan = planner.plan({
    analysis: {
      ...analyseQuestion("What is ATP?", "", [], [], "medium"),
      script: "latin",
      requestKind: "research",
      ambiguity: false,
      confidence: 0.8,
    } as SISMAnalysis,
    evidence: { evidence: [], sources: [] },
    effort: "medium",
  });
  assert.equal(simplePlan.subQuestions, undefined);
});

/* ─── Grounded generation · intelligence system guidance ─────────────────── */

function createCapturingGateway(): { gateway: ProviderGateway; instruction: () => string } {
  let instruction = "";
  const gateway: ProviderGateway = {
    stream: async function* (input: {
      messages: unknown[];
      systemInstruction: string;
      effort: "low" | "medium" | "high";
      abortSignal?: AbortSignal;
    }) {
      instruction = input.systemInstruction;
      yield "Photosynthesis converts light into energy.";
      return { finishReason: null, model: "test-model" };
    },
  };
  return { gateway, instruction: () => instruction };
}

async function captureInstruction(
  input: {
    message: string;
    analysis: SISMAnalysis;
    evidence: SISMEvidenceBundle;
    plan: SISMResponsePlan;
    images: SISMImageBundle;
  }
): Promise<string> {
  const captured = createCapturingGateway();
  const intelligence: IntelligenceSystem = createIntelligenceSystem();
  const stream = intelligence.generate({
    request: {
      requestId: "req-test",
      conversationId: "conv-test",
      message: input.message,
      history: [],
      effort: "medium",
      responseLanguage: "en",
      allowExternalResearch: false,
    },
    analysis: input.analysis,
    context: {
      messages: [],
      subjectExcerpt: "",
      studentSnapshot: "",
      references: [],
      charBudgetUsed: 0,
      traceReason: "ok",
    },
    memory: { preferences: {}, summaries: [], consentedFacts: [] },
    evidence: input.evidence,
    plan: input.plan,
    images: input.images,
    style: {
      tone: "neutral",
      register: "en",
      emojiLevel: "none",
      verbosity: "balanced",
      restrictions: [],
    },
    gateway: captured.gateway,
  });
  let finalEnvelope: SISMGenerationEnvelope | undefined;
  for await (const event of stream) {
    if (event.type === "done") finalEnvelope = event.envelope;
  }
  assert.ok(finalEnvelope);
  return captured.instruction();
}

const baseContext = {
  messages: [],
  subjectExcerpt: "",
  studentSnapshot: "",
  references: [],
  charBudgetUsed: 0,
  traceReason: "ok",
};

const photosynthesisAnalysis: SISMAnalysis = {
  ...analyseQuestion("What is photosynthesis?", "", [], [], "medium"),
  script: "latin",
  requestKind: "research",
  ambiguity: false,
  confidence: 0.8,
};

test("intelligence adds multi-step and grounded guidance from the plan", async () => {
  const instruction = await captureInstruction({
    message: "What is photosynthesis?",
    analysis: photosynthesisAnalysis,
    evidence: {
      evidence: [
        {
          id: "local-1",
          kind: "local",
          title: "bio-notes.txt",
          text: "Photosynthesis converts light into energy.",
          sourceId: "local-1",
          score: 1,
        },
      ],
      sources: [],
    },
    plan: {
      sections: ["direct_answer", "reasoning", "summary"],
      formatFlags: { images: true },
      depth: "balanced",
      maxOutputTokens: EFFORT_PROFILES.medium.maxTokens,
      subQuestions: ["What is photosynthesis? — explanation"],
    },
    images: {
      images: [
        {
          id: "img-1",
          url: "https://example.com/photosynthesis.png",
          title: "Photosynthesis",
          source: "example.com",
          pageUrl: "https://example.com/photosynthesis",
        },
      ],
    },
  });
  assert.ok(instruction.includes("MULTI-STEP:"), "system instruction should carry multi-step guidance");
  assert.ok(instruction.includes("1. What is photosynthesis? — explanation"));
  assert.ok(instruction.includes("IMAGES:"), "system instruction should carry the retrieved-image anchor");
  assert.ok(instruction.includes("GROUNDING:"), "system instruction should carry grounded-generation rules");
});

test("intelligence omits retrieval guidance when no images were accepted", async () => {
  const instruction = await captureInstruction({
    message: "What is photosynthesis?",
    analysis: photosynthesisAnalysis,
    evidence: { evidence: [], sources: [] },
    plan: {
      sections: ["direct_answer", "reasoning", "summary"],
      formatFlags: {},
      depth: "balanced",
      maxOutputTokens: EFFORT_PROFILES.medium.maxTokens,
    },
    images: { images: [] },
  });
  assert.ok(!instruction.includes("IMAGES: Two relevant web images"));
  assert.ok(!instruction.includes("IMAGES: Retrieval ran but no image was accepted"));
});

/* ─── Evidence · uploaded documents stay primary ─────────────────────────── */

test("knowledge system keeps uploaded documents as primary evidence", async () => {
  const knowledge: KnowledgeSystem = createKnowledgeSystem();
  const bundle = await knowledge.retrieve({
    analysis: photosynthesisAnalysis,
    subjectContext: {
      subjectId: "subject-bio",
      subjectTitle: "Biology",
      files: [
        { name: "bio-notes.txt", mimeType: "text/plain", content: "Photosynthesis converts light into chemical energy." },
      ],
    },
    allowWeb: false,
    effort: "medium",
    evidenceBudget: 10_000,
    cache: new Map(),
  });
  assert.equal(bundle.degraded, undefined);
  assert.equal(bundle.evidence.length, 1);
  assert.equal(bundle.evidence[0].kind, "local");
  assert.ok(bundle.evidence[0].text.includes("Photosynthesis"));
  assert.deepEqual(bundle.sources, []);
});
