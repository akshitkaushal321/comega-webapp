import test from "node:test";
import assert from "node:assert/strict";
import { discoverSubjectLibrary, computeSubjectVersion } from "../src/lib/library/subject-discovery.ts";
import { postRerankHybridChunks } from "../src/lib/ai/rag/retriever.ts";
import { createKnowledgeSystem } from "../src/lib/sism/knowledge.ts";
import { createIntelligenceSystem } from "../src/lib/sism/intelligence.ts";
import { createSISMOrchestrator } from "../src/lib/sism/orchestrator.ts";
import { recallUserContext } from "../src/lib/sism/memory.ts";
import { buildComegaSystemPrompt } from "../src/lib/ai/system-prompt.ts";
import type { SimilaritySearchResult } from "../src/lib/ai/rag/types.ts";
import type { ProviderGateway, SISMRequest } from "../src/types/sism.ts";

function makeMockSupabase(options: {
  docs: Array<Record<string, unknown>>;
  chunks?: Array<Record<string, unknown>>;
  ioDelayMs?: number;
}) {
  const delay = () =>
    options.ioDelayMs ? new Promise((r) => setTimeout(r, options.ioDelayMs)) : Promise.resolve();

  const makeQuery = (table: string) => {
    const state = { hasNotNull: false };
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: () => builder,
      gte: () => builder,
      not: () => {
        state.hasNotNull = true;
        return builder;
      },
      order: () => builder,
      limit: async () => {
        await delay();
        if (table === "study_documents") return { data: options.docs, error: null };
        if (table === "document_chunks") return { data: options.chunks ?? [], error: null };
        return { data: [], error: null };
      },
      maybeSingle: async () => {
        await delay();
        return { data: null, error: null };
      },
      then: async (resolve: (val: unknown) => void) => {
        await delay();
        if (table === "study_documents") return resolve({ data: options.docs, error: null });
        if (table === "document_chunks") return resolve({ data: options.chunks ?? [], error: null });
        return resolve({ data: [], error: null });
      },
    };
    return builder;
  };

  return {
    from: (table: string) => makeQuery(table),
    storage: {
      from: () => ({
        download: async () => ({ data: null, error: new Error("not mocked") }),
      }),
    },
  } as unknown as Parameters<typeof discoverSubjectLibrary>[0]["supabase"];
}

test("discoverSubjectLibrary discovers all subject files, skips OCR for indexed PDFs, and flags unavailable files", async () => {
  const supabase = makeMockSupabase({
    docs: [
      {
        id: "doc-pdf-1",
        filename: "OS_Lecture_1.pdf",
        storage_key: "study-files/u1/OS_Lecture_1.pdf",
        mime_type: "application/pdf",
        status: "ready",
        rag_status: "indexed",
        page_count: 14,
        content: null,
        created_at: "2026-12-10T10:00:00Z",
      },
      {
        id: "doc-docx-2",
        filename: "Memory_Notes.docx",
        storage_key: "study-files/u1/Memory_Notes.docx",
        mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        status: "ready",
        rag_status: "pending",
        page_count: 1,
        content: "[Page 1]\n# Virtual Memory\nPaging divides physical memory into fixed-size frames.\n\n[Page 2]\n# Page Replacement\nLRU evicts the least recently used page.",
        created_at: "2026-12-11T10:00:00Z",
      },
      {
        id: "doc-failed-3",
        filename: "Scanned_Book.pdf",
        storage_key: "study-files/u1/Scanned_Book.pdf",
        mime_type: "application/pdf",
        status: "failed",
        rag_status: "failed",
        rag_error: "OCR timeout",
        page_count: 120,
        content: null,
        created_at: "2026-12-12T10:00:00Z",
      },
    ],
    chunks: [
      {
        document_id: "doc-pdf-1",
        document_title: "OS_Lecture_1.pdf",
        page_number: 1,
        section_heading: "Process Scheduling",
      },
      {
        document_id: "doc-pdf-1",
        document_title: "OS_Lecture_1.pdf",
        page_number: 6,
        section_heading: "Deadlocks & Banker's Algorithm",
      },
    ],
  });

  const result = await discoverSubjectLibrary({
    supabase,
    userId: "u1",
    subjectId: "subj-os",
    // Client sends the already-indexed PDF as a fileUrl: backend must skip OCR!
    clientFiles: [
      {
        name: "OS_Lecture_1.pdf",
        mimeType: "application/pdf",
        fileUrl: "https://example.com/signed-os.pdf",
      },
    ],
  });

  assert.deepEqual(result.indexedDocumentTitles, ["OS_Lecture_1.pdf"]);
  assert.equal(result.unindexedClientPdfs.length, 0, "Already-indexed PDF must not trigger OCR");
  assert.equal(result.inlineFiles.length, 1);
  assert.equal(result.inlineFiles[0].name, "Memory_Notes.docx");
  assert.equal(result.unavailableFiles.length, 1);
  assert.equal(result.unavailableFiles[0].name, "Scanned_Book.pdf");
  assert.equal(result.unavailableFiles[0].status, "failed");
  assert.equal(result.outlines.length, 1);
  assert.equal(result.outlines[0].headings.length, 2);
});

test("computeSubjectVersion changes immediately when a document is added, updated, or deleted", () => {
  const base = [
    { id: "d1", filename: "a.pdf", storage_key: "k1", mime_type: "application/pdf", status: "ready", rag_status: "indexed", page_count: 5, content: "hello", created_at: "2026-12-01" },
  ];
  const v1 = computeSubjectVersion(base);
  const vAdded = computeSubjectVersion([
    ...base,
    { id: "d2", filename: "b.txt", storage_key: "k2", mime_type: "text/plain", status: "ready", rag_status: "pending", page_count: 1, content: "world", created_at: "2026-12-02" },
  ]);
  const vUpdated = computeSubjectVersion([
    { ...base[0], content: "hello updated" },
  ]);
  const vDeleted = computeSubjectVersion([]);

  assert.notEqual(v1, vAdded);
  assert.notEqual(v1, vUpdated);
  assert.notEqual(v1, vDeleted);
});

test("postRerankHybridChunks enforces cross-document diversity and boosts follow-up preferredDocuments", () => {
  const chunks: SimilaritySearchResult[] = [
    { chunkId: "a1", documentId: "doc-a", documentTitle: "Chapter1.pdf", content: "Virtual memory uses paging and page tables for translation.", pageNumber: 2, similarity: 0.85, rrfScore: 0.032 },
    { chunkId: "a2", documentId: "doc-a", documentTitle: "Chapter1.pdf", content: "Page tables map virtual pages to physical memory frames.", pageNumber: 3, similarity: 0.82, rrfScore: 0.030 },
    { chunkId: "a3", documentId: "doc-a", documentTitle: "Chapter1.pdf", content: "TLB caches recent virtual memory page table entries.", pageNumber: 4, similarity: 0.80, rrfScore: 0.029 },
    { chunkId: "b1", documentId: "doc-b", documentTitle: "Lab_Notes.docx", content: "Virtual memory lab compares FIFO and LRU page replacement.", pageNumber: 1, similarity: 0.78, rrfScore: 0.027 },
  ];

  const diverse = postRerankHybridChunks(chunks, "virtual memory page", 3);
  const docIds = new Set(diverse.map((c) => c.documentId));
  assert.ok(docIds.has("doc-a") && docIds.has("doc-b"), "Both documents should be represented");

  const boosted = postRerankHybridChunks(chunks, "virtual memory page", 2, {
    preferredDocuments: ["Lab_Notes.docx"],
  });
  assert.ok(boosted.some((c) => c.documentTitle === "Lab_Notes.docx"));
});

test("intelligence system preserves page citations and forbids pretending to read unavailable files", async () => {
  const intelligence = createIntelligenceSystem();
  let capturedSystem = "";
  const gateway: ProviderGateway = {
    async *stream({ systemInstruction }) {
      capturedSystem = systemInstruction;
      yield "Paging maps virtual pages to physical frames (Memory_Notes.docx, p. 2).";
      return { finishReason: "stop", model: "mock" };
    },
  };

  const request: SISMRequest = {
    requestId: "req-cit-1",
    conversationId: "conv-1",
    message: "Explain paging from my notes",
    history: [],
    effort: "medium",
    responseLanguage: "en",
    allowExternalResearch: false,
    subjectContext: {
      subjectId: "subj-os",
      subjectTitle: "Operating Systems",
      files: [{ name: "Memory_Notes.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", content: "[Page 2]\nPaging maps virtual pages to physical frames." }],
      unavailableFiles: [{ name: "Broken_Scan.pdf", status: "failed", reason: "OCR timeout" }],
      outlines: [{ documentId: "d1", documentTitle: "OS_Lecture_1.pdf", pageCount: 14, headings: [{ heading: "Paging", pageNumber: 4 }] }],
    },
  };

  const evidence = await createKnowledgeSystem({
    retrieveChunks: async () => ({ formattedContext: "", matchedChunks: [], sourceCitations: [] }),
  }).retrieve({
    analysis: {
      language: "en",
      script: "latin",
      tone: "neutral",
      intent: "general",
      keyphrases: ["paging", "virtual", "frames"],
      isFollowUp: false,
      resolvedQuestion: "Explain paging from my notes",
      queries: ["paging"],
      requestKind: "research",
      ambiguity: false,
      confidence: 0.9,
    },
    subjectContext: request.subjectContext,
    allowWeb: false,
    effort: "medium",
    evidenceBudget: 4000,
  });

  assert.equal(evidence.evidence[0].page, 2);

  let envelopeCitations: unknown[] = [];
  for await (const ev of intelligence.generate({
    request,
    analysis: {
      language: "en",
      script: "latin",
      tone: "neutral",
      intent: "general",
      keyphrases: ["paging"],
      isFollowUp: false,
      resolvedQuestion: "Explain paging from my notes",
      queries: ["paging"],
      requestKind: "research",
      ambiguity: false,
      confidence: 0.9,
    },
    context: { messages: [], subjectExcerpt: "", studentSnapshot: "", references: [], charBudgetUsed: 0, traceReason: "ok" },
    memory: { preferences: {}, summaries: [], consentedFacts: [] },
    evidence,
    plan: { sections: ["direct_answer"], depth: "balanced", maxOutputTokens: 1200, formatFlags: { math: false, table: false, chart: false, images: false } },
    images: { images: [] },
    style: { tone: "neutral", register: "en", emojiLevel: "none", verbosity: "balanced", restrictions: [] },
    gateway,
  })) {
    if (ev.type === "done") {
      envelopeCitations = ev.envelope.citations ?? [];
    }
  }

  assert.ok(capturedSystem.includes("UNAVAILABLE / UNINDEXED SUBJECT FILES"));
  assert.ok(capturedSystem.includes("Broken_Scan.pdf"));
  assert.ok(capturedSystem.includes("OS_Lecture_1.pdf (14p): Paging (p. 4)"));
  assert.ok(capturedSystem.includes("(p. 2)"));
  assert.equal(envelopeCitations.length, 1);
  assert.equal((envelopeCitations[0] as { pageLocator: number }).pageLocator, 2);
});

test("performance benchmark: parallel recallUserContext, prompt compaction, and SISM TTFT", async () => {
  // 1. Prompt size reduction check
  const prompt = buildComegaSystemPrompt({ subjectTitle: "Physics" });
  assert.ok(prompt.length < 5500, `System prompt should stay compact (<5500 chars), got ${prompt.length}`);

  // 2. Parallelized recallUserContext vs 7x sequential (35ms per query)
  const delayedClient = makeMockSupabase({ docs: [], ioDelayMs: 35 });
  const memStart = performance.now();
  await recallUserContext(delayedClient as never, "u1", "c1", { subjectId: "s1" });
  const memElapsedMs = performance.now() - memStart;
  assert.ok(memElapsedMs < 150, `Parallel recallUserContext should finish in <150ms (was ${Math.round(memElapsedMs)}ms vs ~245ms+ sequential)`);

  // 3. End-to-end SISM orchestrator TTFT & total latency with streaming gateway
  const orchestrator = createSISMOrchestrator({
    gateway: {
      async *stream() {
        await new Promise((r) => setTimeout(r, 15));
        yield "Direct ";
        yield "answer ";
        yield "(Notes.txt, p. 1).";
        return { finishReason: "stop", model: "mock-fast" };
      },
    },
    knowledge: createKnowledgeSystem({
      retrieveChunks: async () => ({ formattedContext: "", matchedChunks: [], sourceCitations: [] }),
    }),
    memory: {
      recall: async () => ({ preferences: {}, summaries: [], consentedFacts: [] }),
      remember: async () => { throw new Error("unused"); },
      forget: async () => {},
    },
  });

  const t0 = performance.now();
  let ttftMs = 0;
  for await (const ev of orchestrator.run({
    requestId: "bench-1",
    conversationId: "conv-bench",
    message: "What is Newton's second law?",
    history: [],
    effort: "medium",
    responseLanguage: "en",
    allowExternalResearch: false,
    subjectContext: {
      subjectId: "subj-phys",
      subjectTitle: "Physics",
      files: [{ name: "Notes.txt", mimeType: "text/plain", content: "Newton's second law states F = ma." }],
    },
  })) {
    if (ev.type === "token" && ttftMs === 0) {
      ttftMs = performance.now() - t0;
    }
  }
  const totalMs = performance.now() - t0;
  console.info(`[benchmark] promptChars=${prompt.length} parallelMemoryMs=${Math.round(memElapsedMs)} sismTtftMs=${Math.round(ttftMs)} sismTotalMs=${Math.round(totalMs)}`);
  assert.ok(ttftMs < 200, `SISM TTFT should be <200ms with mocked gateway, got ${Math.round(ttftMs)}ms`);
});
