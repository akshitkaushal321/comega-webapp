import test from "node:test";
import assert from "node:assert/strict";
import {
  computeBackoffMs,
  deriveDocumentStatus,
  getIncompletePages,
  pageCheckpointId,
  shouldRetryPage,
  summarizePages,
} from "../src/lib/processing/pipeline-state.ts";
import type { PageProcessingRecord } from "../src/types/processing.ts";

function page(status: PageProcessingRecord["status"], retryCount = 0): PageProcessingRecord {
  return { documentId: "doc-1", pageNumber: 1, status, retryCount };
}

test("deriveDocumentStatus: no pages yet means processing", () => {
  assert.equal(deriveDocumentStatus([]), "processing");
});

test("deriveDocumentStatus: all pages embedded means ready", () => {
  assert.equal(
    deriveDocumentStatus([page("embedded"), page("embedded"), page("chunked"), page("extracted")]),
    "ready"
  );
});

test("deriveDocumentStatus: any in-flight page keeps the document processing", () => {
  assert.equal(deriveDocumentStatus([page("embedded"), page("extracting")]), "processing");
  assert.equal(deriveDocumentStatus([page("embedded"), page("pending")]), "processing");
});

test("deriveDocumentStatus: a partially indexed document is never ready", () => {
  assert.equal(deriveDocumentStatus([page("embedded"), page("failed")]), "partial");
  assert.equal(deriveDocumentStatus([page("embedded"), page("skipped_empty")]), "partial");
});

test("deriveDocumentStatus: all pages failing means failed", () => {
  assert.equal(deriveDocumentStatus([page("failed"), page("failed")]), "failed");
  assert.equal(deriveDocumentStatus([page("failed"), page("skipped_empty")]), "failed");
});

test("summarizePages counts each state and the completion percentage", () => {
  const summary = summarizePages([
    page("embedded"),
    page("embedded"),
    page("failed"),
    page("skipped_empty"),
    page("pending"),
  ]);
  assert.deepEqual(summary, {
    total: 5,
    complete: 2,
    failed: 1,
    missing: 1,
    pending: 1,
    percentComplete: 40,
  });
});

test("computeBackoffMs grows exponentially and honours the cap", () => {
  assert.equal(computeBackoffMs(1), 1000);
  assert.equal(computeBackoffMs(2), 2000);
  assert.equal(computeBackoffMs(3), 4000);
  assert.equal(computeBackoffMs(10, { baseMs: 1000, maxMs: 30_000 }), 30_000);
});

test("computeBackoffMs applies bounded jitter", () => {
  const low = computeBackoffMs(3, { jitterRatio: 0.5, random: () => 0 });
  const high = computeBackoffMs(3, { jitterRatio: 0.5, random: () => 1 });
  assert.equal(low, 2000); // 4000 - 50%
  assert.equal(high, 6000); // 4000 + 50%
});

test("shouldRetryPage retries failures until the retry budget is spent", () => {
  assert.equal(shouldRetryPage(page("failed", 0), 3), true);
  assert.equal(shouldRetryPage(page("failed", 2), 3), true);
  assert.equal(shouldRetryPage(page("failed", 3), 3), false);
  assert.equal(shouldRetryPage(page("embedded", 0), 3), false);
});

test("getIncompletePages returns pending pages and retryable failures only", () => {
  const pages = [
    { ...page("embedded"), pageNumber: 1 },
    { ...page("failed", 0), pageNumber: 2 },
    { ...page("failed", 5), pageNumber: 3 },
    { ...page("pending"), pageNumber: 4 },
    { ...page("skipped_empty"), pageNumber: 5 },
  ];
  const incomplete = getIncompletePages(pages, 3).map((p) => p.pageNumber);
  assert.deepEqual(incomplete, [2, 4]);
});

test("pageCheckpointId is deterministic and unique per page", () => {
  assert.equal(pageCheckpointId("doc-9", 12), "page-doc-9-12");
  assert.notEqual(pageCheckpointId("doc-9", 12), pageCheckpointId("doc-9", 13));
});
