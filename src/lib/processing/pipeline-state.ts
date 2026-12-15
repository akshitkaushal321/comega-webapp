/**
 * Pure state machine for the document processing pipeline.
 *
 * Kept free of I/O so it can be unit-tested without a database and shared
 * verbatim between the web app and the mobile app. Persistence lives in
 * `job-store.ts`.
 */

import type {
  DocumentProcessingStatus,
  PageProcessingRecord,
  PageProcessingStatus,
  PageStatusSummary,
} from "@/types";

/** Page states that count as fully processed content. */
export const COMPLETE_PAGE_STATES: ReadonlySet<PageProcessingStatus> = new Set([
  "extracted",
  "chunked",
  "embedded",
]);

/**
 * Page states that mean content is missing. `skipped_empty` (image-only page
 * with no OCR) is treated as missing so a document is never marked `ready`
 * while part of it could not be read.
 */
export const MISSING_PAGE_STATES: ReadonlySet<PageProcessingStatus> = new Set([
  "failed",
  "skipped_empty",
]);

export const IN_FLIGHT_PAGE_STATES: ReadonlySet<PageProcessingStatus> = new Set([
  "pending",
  "extracting",
]);

export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  /** 0–1 fraction of the delay to randomise. Default 0 (deterministic). */
  jitterRatio?: number;
  /** Injectable RNG for tests. Defaults to Math.random. */
  random?: () => number;
}

/**
 * Exponential backoff for page/job retries: base * 2^(attempt-1), capped at
 * maxMs, with optional jitter. `attempt` is 1-based.
 */
export function computeBackoffMs(attempt: number, options: BackoffOptions = {}): number {
  const baseMs = options.baseMs ?? 1_000;
  const maxMs = options.maxMs ?? 30_000;
  const jitterRatio = options.jitterRatio ?? 0;
  const random = options.random ?? Math.random;

  const safeAttempt = Math.max(1, Math.floor(attempt));
  const raw = Math.min(maxMs, baseMs * 2 ** (safeAttempt - 1));
  if (jitterRatio <= 0) return Math.round(raw);

  const spread = raw * Math.min(1, jitterRatio);
  const offset = (random() * 2 - 1) * spread;
  return Math.max(0, Math.round(Math.min(maxMs, raw + offset)));
}

/** True when a failed page still has retries left. */
export function shouldRetryPage(
  record: Pick<PageProcessingRecord, "status" | "retryCount">,
  maxRetries = 3
): boolean {
  return record.status === "failed" && (record.retryCount ?? 0) < maxRetries;
}

/**
 * Derives the document status from its pages.
 *
 * Hard rules:
 * - Any page still in flight → `processing`.
 * - Every page complete → `ready`.
 * - Some pages complete and some missing → `partial` (NOT ready).
 * - No page complete → `failed`.
 * - No pages yet → `processing` (a job exists but has not run).
 */
export function deriveDocumentStatus(
  pages: Array<Pick<PageProcessingRecord, "status">>
): DocumentProcessingStatus {
  if (pages.length === 0) return "processing";

  if (pages.some((page) => IN_FLIGHT_PAGE_STATES.has(page.status))) return "processing";

  const complete = pages.filter((page) => COMPLETE_PAGE_STATES.has(page.status)).length;
  if (complete === pages.length) return "ready";
  if (complete > 0) return "partial";
  return "failed";
}

/** Counts pages by state and computes completion percentage. */
export function summarizePages(
  pages: Array<Pick<PageProcessingRecord, "status">>
): PageStatusSummary {
  const total = pages.length;
  let complete = 0;
  let failed = 0;
  let missing = 0;
  let pending = 0;

  for (const page of pages) {
    if (COMPLETE_PAGE_STATES.has(page.status)) complete += 1;
    else if (page.status === "failed") failed += 1;
    else if (page.status === "skipped_empty") missing += 1;
    else pending += 1;
  }

  return {
    total,
    complete,
    failed,
    missing,
    pending,
    percentComplete: total === 0 ? 0 : Math.round((complete / total) * 100),
  };
}

/** Pages that still need work (pending or retryable failures). */
export function getIncompletePages(
  pages: PageProcessingRecord[],
  maxRetries = 3
): PageProcessingRecord[] {
  return pages.filter(
    (page) =>
      IN_FLIGHT_PAGE_STATES.has(page.status) || shouldRetryPage(page, maxRetries)
  );
}

/** Deterministic, idempotent storage key for a page checkpoint. */
export function pageCheckpointId(documentId: string, pageNumber: number): string {
  return `page-${documentId}-${pageNumber}`;
}
