import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  chunkDocumentPages,
  chunkDocumentText,
  splitPageMarkers,
} from "../src/lib/ai/rag/chunker.ts";
import {
  computeReciprocalRankFusion,
  filterWeakEvidence,
  keywordOverlap,
  postRerankHybridChunks,
  retrieveRelevantChunks,
} from "../src/lib/ai/rag/retriever.ts";
import type { SimilaritySearchResult } from "../src/lib/ai/rag/types.ts";
import { mergeExtractionContinuation, splitExtractionPages } from "../src/lib/ai/pdf-extract.ts";

const para = (sentence: string, times = 6) =>
  Array.from({ length: times }, () => sentence).join(" ");

function chunk(id: string, content: string, extra: Partial<SimilaritySearchResult> = {}): SimilaritySearchResult {
  return {
    chunkId: id,
    documentId: "doc-1",
    documentTitle: "Course Material",
    content,
    pageNumber: 1,
    similarity: 0.5,
    ...extra,
  };
}

describe("chunker: page fidelity", () => {
  test("chunkDocumentPages preserves page numbers per chunk", () => {
    const pages = [
      { pageNumber: 1, text: para("Photosynthesis converts light energy into chemical energy in plants.") },
      { pageNumber: 2, text: para("Mitochondria generate ATP through oxidative phosphorylation in cells.") },
      { pageNumber: 7, text: para("Osmosis moves water across a semipermeable membrane toward higher solute.") },
    ];
    const chunks = chunkDocumentPages(pages, "doc-1", "sub-1", { chunkSize: 300, minChunkLength: 20 });
    assert.ok(chunks.length >= 3);
    const pagesSeen = new Set(chunks.map((c) => c.pageNumber));
    assert.deepEqual([...pagesSeen].sort((a, b) => a - b), [1, 2, 7]);
    assert.ok(chunks.some((c) => c.pageNumber === 7 && c.content.includes("Osmosis")));
    assert.ok(chunks.every((c) => c.id.startsWith("chk-doc-1-")));
    const indices = chunks.map((c) => c.chunkIndex);
    assert.deepEqual(indices, indices.map((_, i) => i));
  });

  test("chunkDocumentText splits [Page N] markers into true pages", () => {
    const text = `[Page 1]\n${para("Alpha content about gravity and falling bodies.")}\n\n[Page 4]\n${para("Beta content about electromagnetic induction in coils.")}`;
    const chunks = chunkDocumentText(text, "doc-9", "sub-9", 1, { chunkSize: 300, minChunkLength: 20 });
    assert.ok(chunks.some((c) => c.pageNumber === 4 && c.content.includes("electromagnetic")));
    assert.ok(chunks.some((c) => c.pageNumber === 1 && c.content.includes("gravity")));
    assert.ok(!chunks.some((c) => c.content.includes("[Page")));
  });

  test("splitPageMarkers keeps order and drops empty segments", () => {
    const parts = splitPageMarkers("intro\n\n[Page 2]\nbody two\n\n[Page 3]\nbody three");
    assert.deepEqual(parts.map((p) => p.pageNumber), [1, 2, 3]);
  });
});

describe("chunker: no silent content loss", () => {
  test("large documents keep (nearly) all text across chunks", () => {
    const sentence = "The mitochondria is the powerhouse of the cell. ";
    const text = Array.from({ length: 4000 }, () => sentence).join("").trim();
    const chunks = chunkDocumentText(text, "doc-big", "sub-1", 1, { chunkSize: 800, chunkOverlap: 150, minChunkLength: 20 });
    const total = chunks.reduce((sum, c) => sum + c.content.length, 0);
    // Overlap adds duplicated text, so joined chunks must cover the input.
    assert.ok(total >= text.length * 0.95, `covered ${total} of ${text.length}`);
    assert.ok(chunks.length > 50);
  });

  test("short trailing remainder is merged, not dropped", () => {
    const body = para("A sufficiently long paragraph about thermodynamics and entropy changes in isolated systems today.", 10);
    const text = `${body}\n\nTiny tail note.`;
    const chunks = chunkDocumentText(text, "doc-2", "sub-1", 1, { chunkSize: 400, minChunkLength: 100 });
    const joined = chunks.map((c) => c.content).join("\n");
    assert.ok(joined.includes("Tiny tail note."), "trailing short text survived");
  });

  test("markdown tables stay intact within a chunk", () => {
    const table = ["| Term | Definition |", "|---|---|", "| Osmosis | Water movement across membrane |", "| Diffusion | Solute movement down gradient |"].join("\n");
    const text = `${para("Cell transport moves substances across membranes in several distinct ways.", 8)}\n\n${table}`;
    const chunks = chunkDocumentText(text, "doc-3", "sub-1", 1, { chunkSize: 500, minChunkLength: 20 });
    const tableChunk = chunks.find((c) => c.content.includes("| Term |"));
    assert.ok(tableChunk, "table present");
    assert.ok(tableChunk.content.includes("| Diffusion |"), "later table rows stayed with the header");
  });

  test("headings label their chunks and flush the previous section", () => {
    const text = `# Gravity\n\n${para("Gravity attracts masses toward one another across distance.", 8)}\n\n## Orbits\n\n${para("Orbits are paths objects follow when gravity curves their motion.", 8)}`;
    const chunks = chunkDocumentText(text, "doc-4", "sub-1", 1, { chunkSize: 1200, minChunkLength: 20 });
    assert.ok(chunks.some((c) => c.metadata?.sectionHeading === "Gravity"));
    assert.ok(chunks.some((c) => c.metadata?.sectionHeading === "Orbits"));
  });
});

describe("pdf extraction helpers", () => {
  test("splitExtractionPages parses page markers", () => {
    const pages = splitExtractionPages("[Page 1]\nHello world\n\n[Page 2]\nSecond page text");
    assert.deepEqual(pages, [
      { pageNumber: 1, text: "Hello world" },
      { pageNumber: 2, text: "Second page text" },
    ]);
    assert.deepEqual(splitExtractionPages("no markers here"), [{ pageNumber: 1, text: "no markers here" }]);
    assert.deepEqual(splitExtractionPages("   "), []);
  });

  test("mergeExtractionContinuation removes restated overlap", () => {
    const current = "The mitochondria generates ATP through a proton gradient across its inner membrane";
    const merged = mergeExtractionContinuation(current, "inner membrane electron transport chain produces ATP continuously");
    assert.equal(merged.split("inner membrane").length - 1, 1);
    assert.ok(merged.includes("electron transport chain"));
    assert.equal(mergeExtractionContinuation(current, ""), current);
    assert.equal(mergeExtractionContinuation("", "fresh text"), "fresh text");
  });
});

describe("retriever: ranking and evidence", () => {
  test("keywordOverlap is term-based and case-insensitive", () => {
    assert.equal(keywordOverlap("Gravity ORBITS", "gravity pulls objects into orbits"), 1);
    assert.equal(keywordOverlap("quantum entanglement today", "gravity pulls objects"), 0);
  });

  test("RRF fusion ranks chunks present in both rankings first", () => {
    const semantic = [chunk("a", "alpha gravity", { similarity: 0.9 }), chunk("b", "beta", { similarity: 0.5 })];
    const fts = [chunk("b", "beta", { similarity: 0.1 }), chunk("c", "gamma", { similarity: 0.2 })];
    const fused = computeReciprocalRankFusion(semantic, fts, { limit: 3 });
    assert.equal(fused[0].chunkId, "b");
    assert.ok(fused.every((c) => (c.rrfScore ?? 0) > 0));
  });

  test("filterWeakEvidence drops the weak tail but keeps top-ranked chunks", () => {
    const chunks = [
      chunk("strong", "gravity orbits planets around the sun", { similarity: 0.9 }),
      chunk("fts-top", "unrelated words about cooking pasta", { similarity: 0.05, ftsRankPos: 1 }),
      chunk("weak", "totally unrelated content about baking bread", { similarity: 0.05, ftsRankPos: 12 }),
    ];
    const kept = filterWeakEvidence(chunks, "gravity orbits");
    assert.deepEqual(kept.map((c) => c.chunkId).sort(), ["fts-top", "strong"]);
  });

  test("postRerankHybridChunks dedupes near-identical content", () => {
    const dup = "gravity attracts masses toward each other across distance in space";
    const chunks = [
      chunk("one", dup, { similarity: 0.9, rrfScore: 0.03 }),
      chunk("two", dup, { similarity: 0.8 }),
      chunk("three", "orbits are elliptical paths followed by planets around stars", { similarity: 0.7, rrfScore: 0.02 }),
    ];
    const ranked = postRerankHybridChunks(chunks as SimilaritySearchResult[], "gravity orbits", 5);
    assert.equal(ranked.length, 2);
  });
});

describe("cross-user isolation", () => {
  test("retrieval refuses to run without a verified user and token", async () => {
    const noToken = await retrieveRelevantChunks({ query: "gravity", subjectId: "sub-1", userId: "user-a" });
    assert.equal(noToken.degraded, "not_authenticated");
    assert.deepEqual(noToken.matchedChunks, []);

    const noUser = await retrieveRelevantChunks({ query: "gravity", subjectId: "sub-1", accessToken: "token-a" });
    assert.equal(noUser.degraded, "not_authenticated");
    assert.deepEqual(noUser.matchedChunks, []);
  });
});
