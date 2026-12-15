/**
 * Persistence for the document processing pipeline.
 *
 * Every call goes through the caller's user-scoped Supabase client, so RLS is
 * the authorization boundary (`auth.uid() = user_id`) — never the service role.
 *
 * The pipeline schema is applied through the reviewed artifact
 * `lib/ai/rag/migrations/20261214_document_processing_pipeline.sql`. Until it is
 * applied, every function here degrades to a no-op (`null` / `false`) after a
 * single feature probe, so the existing ingestion flow keeps working exactly as
 * before instead of throwing.
 */

import { createUserSupabaseClient } from "@/lib/server-supabase";
import { deriveDocumentStatus, pageCheckpointId, summarizePages } from "@/lib/processing/pipeline-state";
import type {
  DocumentProcessingJob,
  DocumentProcessingStatus,
  PageProcessingRecord,
  PageProcessingStatus,
  JobStatus,
} from "@/types";

type UserClient = NonNullable<ReturnType<typeof createUserSupabaseClient>>;

const SCHEMA_PROBE_TTL_MS = 60_000;
const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205", "PGRST204"]);
let schemaProbe: { available: boolean; at: number } | null = null;

let loggedUnavailable = false;
function logUnavailableOnce(context: string, error: unknown): void {
  if (loggedUnavailable) return;
  loggedUnavailable = true;
  console.warn(
    `[processing] ${context}: pipeline schema not available yet — processing tracking disabled until ` +
      `20261214_document_processing_pipeline.sql is applied.`,
    error instanceof Error ? error.message : error
  );
}

function looksLikeMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code && MISSING_TABLE_CODES.has(error.code)) return true;
  const message = (error.message ?? "").toLowerCase();
  return message.includes("does not exist") || message.includes("could not find the table");
}

/**
 * Whether the processing tables exist. Result is cached briefly so a single
 * ingest request does not probe the schema repeatedly.
 */
export async function isProcessingSchemaAvailable(client: UserClient): Promise<boolean> {
  if (schemaProbe && Date.now() - schemaProbe.at < SCHEMA_PROBE_TTL_MS) {
    return schemaProbe.available;
  }
  const { error } = await client.from("document_processing_jobs").select("id").limit(1);
  // Only a definitive "missing table" disables the feature. Network/other
  // errors keep it enabled and surface normally instead.
  const available = !looksLikeMissingTable(error);
  schemaProbe = { available, at: Date.now() };
  return available;
}

/** Test seam: reset the cached schema probe. */
export function __resetProcessingSchemaProbe(): void {
  schemaProbe = null;
  loggedUnavailable = false;
}

function normalizeJob(row: Record<string, unknown>): DocumentProcessingJob {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    documentId: String(row.document_id),
    status: (row.status as JobStatus) ?? "queued",
    totalPages: row.total_pages == null ? null : Number(row.total_pages),
    completedPages: Number(row.completed_pages ?? 0),
    failedPages: Number(row.failed_pages ?? 0),
    attemptCount: Number(row.attempt_count ?? 0),
    lastError: (row.last_error as string | null) ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

/** Creates a `queued` job for a document. Returns null when unavailable. */
export async function createProcessingJob(
  client: UserClient,
  params: { userId: string; documentId: string; totalPages?: number | null }
): Promise<DocumentProcessingJob | null> {
  if (!(await isProcessingSchemaAvailable(client))) return null;
  const now = new Date().toISOString();
  const row = {
    id: `job-${params.documentId}-${Date.now().toString(36)}`,
    user_id: params.userId,
    document_id: params.documentId,
    status: "queued" as JobStatus,
    total_pages: params.totalPages ?? null,
    completed_pages: 0,
    failed_pages: 0,
    attempt_count: 0,
    last_error: null,
    created_at: now,
    updated_at: now,
  };
  const { data, error } = await client
    .from("document_processing_jobs")
    .insert(row)
    .select("*")
    .maybeSingle();
  if (error) {
    logUnavailableOnce("createProcessingJob", error);
    return null;
  }
  return data ? normalizeJob(data as Record<string, unknown>) : null;
}

export async function setJobStatus(
  client: UserClient,
  jobId: string,
  status: JobStatus,
  patch: Partial<{
    totalPages: number | null;
    completedPages: number;
    failedPages: number;
    attemptCount: number;
    lastError: string | null;
  }> = {}
): Promise<boolean> {
  if (!(await isProcessingSchemaAvailable(client))) return false;
  const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (patch.totalPages !== undefined) update.total_pages = patch.totalPages;
  if (patch.completedPages !== undefined) update.completed_pages = patch.completedPages;
  if (patch.failedPages !== undefined) update.failed_pages = patch.failedPages;
  if (patch.attemptCount !== undefined) update.attempt_count = patch.attemptCount;
  if (patch.lastError !== undefined) update.last_error = patch.lastError;
  const { error } = await client.from("document_processing_jobs").update(update).eq("id", jobId);
  if (error) {
    logUnavailableOnce("setJobStatus", error);
    return false;
  }
  return true;
}

/** Upserts the document-level processing state (status, counters, timestamps). */
export async function setDocumentProcessingState(
  client: UserClient,
  documentId: string,
  patch: Partial<{
    status: DocumentProcessingStatus;
    totalPages: number | null;
    indexedPages: number;
    processingError: string | null;
    startedAt: string | null;
    completedAt: string | null;
  }>
): Promise<boolean> {
  if (!(await isProcessingSchemaAvailable(client))) return false;
  const update: Record<string, unknown> = {};
  if (patch.status !== undefined) update.status = patch.status;
  if (patch.totalPages !== undefined) update.total_pages = patch.totalPages;
  if (patch.indexedPages !== undefined) update.indexed_pages = patch.indexedPages;
  if (patch.processingError !== undefined) update.processing_error = patch.processingError;
  if (patch.startedAt !== undefined) update.processing_started_at = patch.startedAt;
  if (patch.completedAt !== undefined) update.processing_completed_at = patch.completedAt;
  if (Object.keys(update).length === 0) return true;
  const { error } = await client.from("study_documents").update(update).eq("id", documentId);
  if (error) {
    logUnavailableOnce("setDocumentProcessingState", error);
    return false;
  }
  return true;
}

/** Upserts page checkpoints for a document (idempotent by page number). */
export async function upsertPageStatuses(
  client: UserClient,
  userId: string,
  documentId: string,
  pages: PageProcessingRecord[]
): Promise<boolean> {
  if (!pages.length) return true;
  if (!(await isProcessingSchemaAvailable(client))) return false;
  const now = new Date().toISOString();
  const rows = pages.map((page) => ({
    id: pageCheckpointId(documentId, page.pageNumber),
    user_id: userId,
    document_id: documentId,
    page_number: page.pageNumber,
    status: page.status,
    chunk_count: page.chunkCount ?? 0,
    extracted_chars: page.extractedChars ?? 0,
    retry_count: page.retryCount ?? 0,
    error: page.error ?? null,
    updated_at: now,
  }));
  const { error } = await client
    .from("page_processing_status")
    .upsert(rows, { onConflict: "id" });
  if (error) {
    logUnavailableOnce("upsertPageStatuses", error);
    return false;
  }
  return true;
}

export async function getPageStatuses(
  client: UserClient,
  documentId: string
): Promise<PageProcessingRecord[]> {
  if (!(await isProcessingSchemaAvailable(client))) return [];
  const { data, error } = await client
    .from("page_processing_status")
    .select("document_id, page_number, status, chunk_count, extracted_chars, retry_count, error")
    .eq("document_id", documentId)
    .order("page_number", { ascending: true });
  if (error || !data) {
    if (error) logUnavailableOnce("getPageStatuses", error);
    return [];
  }
  return (data as Array<Record<string, unknown>>).map((row) => ({
    documentId: String(row.document_id),
    pageNumber: Number(row.page_number),
    status: (row.status as PageProcessingStatus) ?? "pending",
    chunkCount: Number(row.chunk_count ?? 0),
    extractedChars: Number(row.extracted_chars ?? 0),
    retryCount: Number(row.retry_count ?? 0),
    error: (row.error as string | null) ?? null,
  }));
}

/**
 * Recomputes and persists the document status from its page records.
 * Never marks a document `ready` unless every page is complete.
 */
export async function recomputeDocumentStatusFromPages(
  client: UserClient,
  documentId: string
): Promise<DocumentProcessingStatus | null> {
  const pages = await getPageStatuses(client, documentId);
  if (!pages.length) return null;
  const summary = summarizePages(pages);
  const status = deriveDocumentStatus(pages);
  await setDocumentProcessingState(client, documentId, {
    status,
    totalPages: summary.total,
    indexedPages: summary.complete,
    completedAt: status === "ready" ? new Date().toISOString() : null,
  });
  return status;
}
