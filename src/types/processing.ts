/**
 * Document processing pipeline types.
 *
 * These describe the asynchronous, resumable ingestion pipeline that replaces
 * the old "extract the whole PDF in one call, then mark it ready" flow.
 * Nothing here performs I/O — see `lib/processing/pipeline-state.ts` for the
 * pure state machine and `lib/processing/job-store.ts` for persistence.
 */

/** Document-level processing state (mirrors `study_documents.status`). */
export type DocumentProcessingStatus =
  | "queued"
  | "processing"
  | "partial"
  | "ready"
  | "failed";

/**
 * Per-page processing state.
 *
 * - `pending` / `extracting` — not finished yet
 * - `extracted` — text obtained (native text layer or OCR)
 * - `chunked` — split into chunks
 * - `embedded` — chunks embedded and stored
 * - `failed` — every retry exhausted; must never be silently ignored
 * - `skipped_empty` — page had no extractable text and OCR was unavailable;
 *   this is a *missing* page and keeps the document out of the `ready` state
 */
export type PageProcessingStatus =
  | "pending"
  | "extracting"
  | "extracted"
  | "chunked"
  | "embedded"
  | "failed"
  | "skipped_empty";

export interface PageProcessingRecord {
  documentId: string;
  pageNumber: number;
  status: PageProcessingStatus;
  /** Number of chunks produced for this page. */
  chunkCount?: number;
  /** Characters of text extracted for this page. */
  extractedChars?: number;
  /** How many times this page has been retried. */
  retryCount?: number;
  error?: string | null;
}

export interface PageStatusSummary {
  total: number;
  complete: number;
  failed: number;
  missing: number;
  pending: number;
  /** 0–100, complete pages only. */
  percentComplete: number;
}

export type JobStatus = "queued" | "running" | "completed" | "failed";

export interface DocumentProcessingJob {
  id: string;
  userId: string;
  documentId: string;
  status: JobStatus;
  /** Real page count once known (null until page-level extraction runs). */
  totalPages: number | null;
  completedPages: number;
  failedPages: number;
  /** Number of whole-job attempts (for backoff across restarts). */
  attemptCount: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}
