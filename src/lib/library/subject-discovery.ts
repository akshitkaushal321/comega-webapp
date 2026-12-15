import type { SupabaseClient } from "@supabase/supabase-js";
import { extractOfficeTextFromBase64, isOfficeAttachment } from "../ai/office-extract.ts";
import { MAX_UPLOAD_BYTES } from "../documents/limits.ts";
import type { SISMSubjectContextFile } from "../../types/sism.ts";

export interface SubjectDocumentRecord {
  id: string;
  filename: string;
  storage_key: string;
  mime_type: string;
  status: string;
  rag_status?: string | null;
  rag_error?: string | null;
  page_count?: number | null;
  content?: string | null;
  created_at?: string | null;
}

export interface UnavailableSubjectFile {
  name: string;
  status: "failed" | "processing" | "pending" | "unreadable";
  reason: string;
}

export interface SubjectOutlineEntry {
  documentId: string;
  documentTitle: string;
  headings: Array<{ heading: string; pageNumber: number }>;
  pageCount: number;
}

export interface SubjectDiscoveryResult {
  /** Version fingerprint over all documents in this subject; changes on add/update/delete. */
  subjectVersion: string;
  /** All filenames discovered in the subject library (indexed + local). */
  allDocumentTitles: string[];
  /** Filenames that are indexed in `document_chunks` and ready for Postgres hybrid RAG. */
  indexedDocumentTitles: string[];
  /** Non-indexed files whose text content is available for in-memory hybrid RAG. */
  inlineFiles: SISMSubjectContextFile[];
  /** Files that exist in the subject library but are not readable/indexed yet. */
  unavailableFiles: UnavailableSubjectFile[];
  /** Client-supplied PDFs that are NOT yet indexed in `document_chunks` and still need extraction. */
  unindexedClientPdfs: Array<{ name: string; fileUrl: string; mimeType: string }>;
  /** Chapter/section outline across indexed subject documents. */
  outlines: SubjectOutlineEntry[];
  /** Timing in ms for the discovery queries. */
  discoveryMs: number;
}

const OUTLINE_CACHE_TTL_MS = 2 * 60_000;
const OUTLINE_CACHE_MAX = 128;
const outlineCache = new Map<string, { value: SubjectOutlineEntry[]; expiresAt: number }>();

const OFFICE_TEXT_CACHE_TTL_MS = 5 * 60_000;
const OFFICE_TEXT_CACHE_MAX = 64;
const officeTextCache = new Map<string, { text: string; expiresAt: number }>();

function hashString(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 33) ^ value.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

export function computeSubjectVersion(
  docs: SubjectDocumentRecord[],
  clientFiles: SISMSubjectContextFile[] = []
): string {
  const docParts = docs
    .map(
      (d) =>
        `${d.id}:${d.rag_status || "pending"}:${d.status}:${d.page_count ?? 1}:${d.content?.length ?? 0}:${d.created_at || ""}`
    )
    .sort();
  const clientParts = clientFiles
    .map((f) => `${f.name}:${f.mimeType}:${f.content?.length ?? 0}:${f.fileUrl ? f.fileUrl.length : 0}`)
    .sort();
  return hashString([...docParts, ...clientParts].join("|"));
}

function isTextOrCodeFile(filename: string, mimeType: string): boolean {
  const lowerMime = mimeType.toLowerCase();
  return (
    lowerMime.startsWith("text/") ||
    lowerMime === "application/json" ||
    /\.(c|cpp|h|hpp|py|java|js|jsx|ts|tsx|html|css|json|csv|md|txt|sql|sh|xml|yaml|yml|rs|go|rb|php)$/i.test(
      filename
    )
  );
}

function isPdfFile(filename: string, mimeType: string): boolean {
  return mimeType.toLowerCase() === "application/pdf" || /\.pdf$/i.test(filename);
}

async function extractStorageDocumentText(
  supabase: SupabaseClient,
  userId: string,
  doc: SubjectDocumentRecord
): Promise<string | null> {
  if (!doc.storage_key) return null;
  const cacheKey = `${userId}:${doc.id}:${doc.created_at || ""}`;
  const cached = officeTextCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.text;
  }

  const bucketPrefix = "study-files/";
  const path = doc.storage_key.startsWith(bucketPrefix)
    ? doc.storage_key.slice(bucketPrefix.length)
    : doc.storage_key;
  if (!path || path.startsWith("/") || path.split("/")[0] !== userId) {
    return null;
  }

  try {
    const { data: file, error } = await supabase.storage.from("study-files").download(path);
    if (error || !file || file.size > MAX_UPLOAD_BYTES) return null;
    const buffer = Buffer.from(await file.arrayBuffer());
    let text = "";
    if (isOfficeAttachment(doc.filename, doc.mime_type)) {
      text = extractOfficeTextFromBase64(buffer.toString("base64"), doc.filename);
    } else if (isTextOrCodeFile(doc.filename, doc.mime_type)) {
      const decoded = buffer.toString("utf8");
      if (!decoded.includes("\u0000")) text = decoded;
    }
    const trimmed = text.trim();
    if (!trimmed) return null;

    if (officeTextCache.size >= OFFICE_TEXT_CACHE_MAX) {
      const oldest = officeTextCache.keys().next().value;
      if (oldest !== undefined) officeTextCache.delete(oldest);
    }
    officeTextCache.set(cacheKey, { text: trimmed, expiresAt: Date.now() + OFFICE_TEXT_CACHE_TTL_MS });
    return trimmed;
  } catch {
    return null;
  }
}

async function fetchSubjectOutlines(
  supabase: SupabaseClient,
  userId: string,
  subjectId: string,
  docs: SubjectDocumentRecord[],
  subjectVersion: string
): Promise<SubjectOutlineEntry[]> {
  const indexedDocs = docs.filter((d) => d.rag_status === "indexed" || d.rag_status === "partial");
  if (indexedDocs.length === 0) return [];

  const cacheKey = `${userId}:${subjectId}:${subjectVersion}`;
  const cached = outlineCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const { data, error } = await supabase
      .from("document_chunks")
      .select("document_id, document_title, page_number, section_heading")
      .eq("user_id", userId)
      .eq("subject_id", subjectId)
      .not("section_heading", "is", null)
      .order("chunk_index", { ascending: true })
      .limit(120);

    if (error || !data) return [];

    const byDoc = new Map<string, SubjectOutlineEntry>();
    for (const doc of indexedDocs) {
      byDoc.set(doc.id, {
        documentId: doc.id,
        documentTitle: doc.filename,
        headings: [],
        pageCount: doc.page_count ?? 1,
      });
    }

    const seenHeadings = new Set<string>();
    for (const row of data as Array<{
      document_id: string;
      document_title: string;
      page_number: number;
      section_heading: string | null;
    }>) {
      const heading = row.section_heading?.trim();
      if (!heading) continue;
      const entry = byDoc.get(row.document_id) ?? {
        documentId: row.document_id,
        documentTitle: row.document_title || "Course Material",
        headings: [],
        pageCount: 1,
      };
      const dedupeKey = `${row.document_id}:${heading.toLowerCase()}`;
      if (!seenHeadings.has(dedupeKey) && entry.headings.length < 15) {
        seenHeadings.add(dedupeKey);
        entry.headings.push({ heading, pageNumber: row.page_number || 1 });
      }
      byDoc.set(row.document_id, entry);
    }

    const outlines = [...byDoc.values()];
    if (outlineCache.size >= OUTLINE_CACHE_MAX) {
      const oldest = outlineCache.keys().next().value;
      if (oldest !== undefined) outlineCache.delete(oldest);
    }
    outlineCache.set(cacheKey, { value: outlines, expiresAt: Date.now() + OUTLINE_CACHE_TTL_MS });
    return outlines;
  } catch {
    return [];
  }
}

/**
 * Discovers all files belonging to a subject in Subject Library (`study_documents`),
 * merges them with any client-supplied files, skips redundant OCR for already-indexed
 * PDFs, extracts unindexed Office/text files when needed, and explicitly surfaces
 * unavailable/unindexed files so the tutor never pretends to have read them.
 */
export async function discoverSubjectLibrary(params: {
  supabase: SupabaseClient | null;
  userId?: string;
  subjectId: string;
  clientFiles?: SISMSubjectContextFile[];
}): Promise<SubjectDiscoveryResult> {
  const startedAt = performance.now();
  const clientFiles = params.clientFiles ?? [];
  const canQueryDb =
    Boolean(params.supabase) &&
    Boolean(params.userId) &&
    Boolean(params.subjectId) &&
    params.subjectId !== "general" &&
    params.subjectId !== "chat-only";

  let dbDocs: SubjectDocumentRecord[] = [];
  if (canQueryDb && params.supabase && params.userId) {
    try {
      const { data, error } = await params.supabase
        .from("study_documents")
        .select("id, filename, storage_key, mime_type, status, rag_status, rag_error, page_count, content, created_at")
        .eq("user_id", params.userId)
        .eq("subject_id", params.subjectId)
        .order("created_at", { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        dbDocs = data as SubjectDocumentRecord[];
      }
    } catch {
      /* Fall back to client-supplied files if DB lookup fails */
    }
  }

  const subjectVersion = computeSubjectVersion(dbDocs, clientFiles);
  const indexedDocumentTitles: string[] = [];
  const indexedLower = new Set<string>();
  const inlineFiles: SISMSubjectContextFile[] = [];
  const inlineLower = new Set<string>();
  const unavailableFiles: UnavailableSubjectFile[] = [];
  const clientByName = new Map<string, SISMSubjectContextFile>();

  for (const file of clientFiles) {
    const key = file.name.trim().toLowerCase();
    if (!clientByName.has(key)) clientByName.set(key, file);
  }

  // Extract up to 2 unindexed Office/text files from storage in parallel if content is absent.
  const storageExtractTargets: SubjectDocumentRecord[] = [];

  for (const doc of dbDocs) {
    const key = doc.filename.trim().toLowerCase();
    const isIndexed = doc.rag_status === "indexed";
    const isPartial = doc.rag_status === "partial";

    if (isIndexed || isPartial) {
      indexedDocumentTitles.push(doc.filename);
      indexedLower.add(key);
      // Partial docs also benefit from inline content if available.
      if (isPartial && doc.content?.trim() && !inlineLower.has(key)) {
        inlineFiles.push({
          name: doc.filename,
          mimeType: doc.mime_type,
          content: doc.content.trim(),
        });
        inlineLower.add(key);
      }
      continue;
    }

    if (doc.content?.trim()) {
      if (!inlineLower.has(key)) {
        inlineFiles.push({
          name: doc.filename,
          mimeType: doc.mime_type,
          content: doc.content.trim(),
        });
        inlineLower.add(key);
      }
      continue;
    }

    const clientFallback = clientByName.get(key);
    if (clientFallback?.content?.trim()) {
      if (!inlineLower.has(key)) {
        inlineFiles.push(clientFallback);
        inlineLower.add(key);
      }
      continue;
    }

    if (
      params.supabase &&
      params.userId &&
      doc.storage_key &&
      storageExtractTargets.length < 2 &&
      (isOfficeAttachment(doc.filename, doc.mime_type) || isTextOrCodeFile(doc.filename, doc.mime_type))
    ) {
      storageExtractTargets.push(doc);
      continue;
    }

    // If it's a PDF with a client fileUrl fallback, it will be handled by unindexedClientPdfs below.
    if (isPdfFile(doc.filename, doc.mime_type) && clientFallback?.fileUrl) {
      continue;
    }

    const status: UnavailableSubjectFile["status"] =
      doc.rag_status === "failed" || doc.status === "failed"
        ? "failed"
        : doc.rag_status === "processing" || doc.status === "processing"
          ? "processing"
          : doc.rag_status === "pending" || doc.status === "queued"
            ? "pending"
            : "unreadable";

    unavailableFiles.push({
      name: doc.filename,
      status,
      reason:
        doc.rag_error ||
        (status === "processing"
          ? "Still processing/indexing in Subject Library."
          : status === "pending"
            ? "Uploaded to Subject Library but not indexed yet."
            : "No readable text could be extracted from this file."),
    });
  }

  if (storageExtractTargets.length > 0 && params.supabase && params.userId) {
    const extracted = await Promise.all(
      storageExtractTargets.map(async (doc) => ({
        doc,
        text: await extractStorageDocumentText(params.supabase!, params.userId!, doc),
      }))
    );
    for (const { doc, text } of extracted) {
      const key = doc.filename.trim().toLowerCase();
      if (text) {
        inlineFiles.push({ name: doc.filename, mimeType: doc.mime_type, content: text });
        inlineLower.add(key);
      } else {
        unavailableFiles.push({
          name: doc.filename,
          status: "unreadable",
          reason: "No readable text could be extracted from this file.",
        });
      }
    }
  }

  // Merge any remaining client-supplied files (e.g., guest mode or freshly attached before DB sync).
  const unindexedClientPdfs: Array<{ name: string; fileUrl: string; mimeType: string }> = [];
  for (const file of clientFiles) {
    const key = file.name.trim().toLowerCase();
    if (indexedLower.has(key)) {
      // Already indexed in Postgres `document_chunks` — skip redundant PDF OCR!
      continue;
    }
    if (file.content?.trim()) {
      if (!inlineLower.has(key)) {
        inlineFiles.push(file);
        inlineLower.add(key);
      }
    } else if (file.fileUrl && isPdfFile(file.name, file.mimeType)) {
      unindexedClientPdfs.push({
        name: file.name,
        fileUrl: file.fileUrl,
        mimeType: file.mimeType,
      });
    }
  }

  const outlines =
    canQueryDb && params.supabase && params.userId
      ? await fetchSubjectOutlines(params.supabase, params.userId, params.subjectId, dbDocs, subjectVersion)
      : [];

  const allDocumentTitles = [
    ...new Set([
      ...indexedDocumentTitles,
      ...inlineFiles.map((f) => f.name),
      ...unindexedClientPdfs.map((f) => f.name),
    ]),
  ];

  return {
    subjectVersion,
    allDocumentTitles,
    indexedDocumentTitles,
    inlineFiles,
    unavailableFiles,
    unindexedClientPdfs,
    outlines,
    discoveryMs: Math.round(performance.now() - startedAt),
  };
}
