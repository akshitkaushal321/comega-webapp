import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeApiRequest, createUserSupabaseClient } from "@/lib/api-auth";
import { extractPdfTextFromBase64, type PdfPageText } from "@/lib/ai/pdf-extract";
import { extractOfficeTextFromBase64, isOfficeAttachment } from "@/lib/ai/office-extract";
import { chunkDocumentPages, chunkDocumentText } from "@/lib/ai/rag/chunker";
import { generateBatchEmbeddings } from "@/lib/ai/rag/embeddings";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/documents/limits";
import {
  createProcessingJob,
  setDocumentProcessingState,
  setJobStatus,
  upsertPageStatuses,
} from "@/lib/processing/job-store";

export const runtime = "nodejs";
export const maxDuration = 120;

const RequestSchema = z.object({
  documentId: z.string().trim().min(1).max(256),
  subjectId: z.string().trim().min(1).max(128),
  /** Re-extract and re-embed even when the document is already indexed. */
  forceReindex: z.boolean().optional(),
}).strict();

/**
 * Hard safety bound for a single indexing pass. Documents beyond this fail
 * explicitly instead of being silently cut at an arbitrary character count.
 */
const MAX_INDEX_CHARS = 4_000_000;
const UPSERT_BATCH_SIZE = 100;

/**
 * Canonical RAG ingestion endpoint.
 *
 * Chunks a stored study document, embeds it with Gemini, and upserts
 * `document_chunks` for the authenticated user. Every read/write goes through
 * the user's JWT so RLS is the authorization boundary (never the service role).
 */
export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request, { scope: "rag-ingest", limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;

  if (!auth.userId || !auth.accessToken) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  const supabase = createUserSupabaseClient(auth.accessToken);
  if (!supabase) {
    return NextResponse.json({ error: "Document indexing is not configured on this server." }, { status: 503 });
  }

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid document-index request." }, { status: 400 });
  const { documentId, subjectId, forceReindex } = parsed.data;

  const { data: subject, error: subjectError } = await supabase
    .from("subjects")
    .select("id")
    .eq("id", subjectId)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (subjectError) return NextResponse.json({ error: "Could not verify subject ownership." }, { status: 503 });
  if (!subject) return NextResponse.json({ error: "Subject not found." }, { status: 404 });

  const { data: document, error: documentError } = await supabase
    .from("study_documents")
    .select("id, subject_id, filename, storage_key, mime_type, content, rag_status")
    .eq("id", documentId)
    .eq("subject_id", subjectId)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (documentError) return NextResponse.json({ error: "Could not load the study document." }, { status: 503 });
  if (!document) return NextResponse.json({ error: "Study document not found." }, { status: 404 });

  const storedContent = typeof document.content === "string" ? document.content.trim() : "";

  // Index once, reuse everywhere: skip unchanged, already-indexed documents
  // unless the caller explicitly forces a rebuild.
  if (document.rag_status === "indexed" && storedContent && !forceReindex) {
    const { count } = await supabase
      .from("document_chunks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", auth.userId)
      .eq("document_id", document.id);
    return NextResponse.json({
      documentId: document.id,
      chunks: count ?? 0,
      embeddedChunks: count ?? 0,
      status: "indexed",
      skipped: true,
    });
  }

  // Phase 1 pipeline tracking (feature-detected). No-ops until the reviewed
  // migration 20261214_document_processing_pipeline.sql is applied, so the
  // existing flow is unchanged when the schema is absent. Page-level records
  // and counters are populated in Phase 2/3; this phase records the job and
  // the document's processing state so ingestion is observable and resumable.
  const job = await createProcessingJob(supabase, { userId: auth.userId, documentId: document.id });
  const failJob = async (message: string) => {
    if (!job) return;
    await setJobStatus(supabase, job.id, "failed", { lastError: message.slice(0, 300) });
    await setDocumentProcessingState(supabase, document.id, {
      status: "failed",
      processingError: message.slice(0, 300),
      completedAt: new Date().toISOString(),
    });
  };
  if (job) {
    await setJobStatus(supabase, job.id, "running", { attemptCount: job.attemptCount + 1 });
    await setDocumentProcessingState(supabase, document.id, {
      status: "processing",
      processingError: null,
      startedAt: new Date().toISOString(),
      completedAt: null,
    });
  }

  try {
    let content = storedContent;
    let pages: PdfPageText[] | null = null;
    let extractionTruncated = false;
    if (!content && document.mime_type === "application/pdf") {
      const extracted = await extractPdfText(supabase, document.storage_key, document.filename, auth.userId, request.signal);
      content = extracted.text;
      pages = extracted.pages;
      extractionTruncated = extracted.truncated;
    } else if (!content && document.storage_key) {
      content = await extractStoredDocumentText(supabase, document.storage_key, document.filename, document.mime_type, auth.userId);
    }
    if (!content) {
      await failJob("No readable text was found in this document.");
      return NextResponse.json({ error: "No readable text was found in this document." }, { status: 422 });
    }
    if (content.length > MAX_INDEX_CHARS) {
      const message = "This document is too large to index in one pass. Split it into smaller files and try again.";
      await failJob(message);
      return NextResponse.json({ error: message }, { status: 422 });
    }

    if (job && pages?.length) {
      await setJobStatus(supabase, job.id, "running", { totalPages: pages.length });
    }

    const chunks = pages && pages.length > 1
      ? chunkDocumentPages(pages, document.id, subjectId, { chunkSize: 800, chunkOverlap: 150, minChunkLength: 20 })
      : chunkDocumentText(content, document.id, subjectId, 1, {
          chunkSize: 800,
          chunkOverlap: 150,
          minChunkLength: 20,
        });
    if (!chunks.length) {
      await failJob("The document did not contain enough readable text to index.");
      return NextResponse.json(
        { error: "The document did not contain enough readable text to index." },
        { status: 422 }
      );
    }

    // Embed + upsert in batches: a failure mid-document keeps earlier batches
    // (deterministic chunk ids make a retry/resume safe) and page checkpoints
    // written per batch show exactly how far indexing got. Embedding every
    // chunk before the first upsert meant one provider hiccup lost all work.
    let embeddedCount = 0;
    let batchFailure: string | null = null;
    const byPage = new Map<number, { chunkCount: number; chars: number; allEmbedded: boolean }>();

    for (let batchStart = 0; batchStart < chunks.length; batchStart += UPSERT_BATCH_SIZE) {
      const batchChunks = chunks.slice(batchStart, batchStart + UPSERT_BATCH_SIZE);
      const batchEmbeddings = await generateBatchEmbeddings(
        batchChunks.map((chunk) => chunk.contextualContent || chunk.content)
      );
      const batchEmbedded = batchEmbeddings.filter((embedding) => embedding?.length === 768).length;

      if (batchEmbedded === 0) {
        // FTS-only indexing silently degrades retrieval — fail loudly instead
        // of upserting chunks with null embeddings.
        batchFailure = "Embedding provider returned no vectors.";
        break;
      }

      const records = batchChunks.map((chunk, offset) => ({
        id: chunk.id,
        user_id: auth.userId,
        document_id: document.id,
        subject_id: subjectId,
        document_title: document.filename,
        chunk_index: chunk.chunkIndex,
        page_number: chunk.pageNumber,
        section_heading: chunk.metadata?.sectionHeading || null,
        content: chunk.content,
        token_count: chunk.tokenCount || null,
        metadata: chunk.metadata || {},
        embedding: batchEmbeddings[offset]?.length === 768 ? batchEmbeddings[offset] : null,
      }));

      let upsertError: { message: string } | null = null;
      for (let attempt = 0; attempt < 2 && !upsertError; attempt += 1) {
        const result = await supabase
          .from("document_chunks")
          .upsert(records, { onConflict: "id" });
        upsertError = result.error;
        if (upsertError && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      if (upsertError) {
        await markFailed(supabase, document.id, auth.userId, upsertError.message);
        await failJob(upsertError.message);
        return NextResponse.json(
          { error: "Document indexing is unavailable. Check that the reviewed RAG schema is applied." },
          { status: 503 }
        );
      }

      embeddedCount += batchEmbedded;
      batchChunks.forEach((chunk, offset) => {
        const entry = byPage.get(chunk.pageNumber) ?? { chunkCount: 0, chars: 0, allEmbedded: true };
        entry.chunkCount += 1;
        entry.chars += chunk.content.length;
        entry.allEmbedded = entry.allEmbedded && batchEmbeddings[offset]?.length === 768;
        byPage.set(chunk.pageNumber, entry);
      });

      // Checkpoint after every batch (feature-detected).
      if (pages?.length) {
        await upsertPageStatuses(
          supabase,
          auth.userId,
          document.id,
          [...byPage.entries()].map(([pageNumber, stats]) => ({
            documentId: document.id,
            pageNumber,
            status: stats.allEmbedded ? ("embedded" as const) : ("chunked" as const),
            chunkCount: stats.chunkCount,
            extractedChars: stats.chars,
            retryCount: 0,
            error: null,
          }))
        );
        if (job) {
          await setJobStatus(supabase, job.id, "running", { completedPages: byPage.size });
        }
      }
    }

    if (embeddedCount === 0 || batchFailure) {
      const message = batchFailure ?? "Embedding provider returned no vectors.";
      await markFailed(supabase, document.id, auth.userId, message);
      await failJob(message);
      return NextResponse.json(
        { error: "Document embeddings could not be generated. Please try again." },
        { status: 502 }
      );
    }

    const { error: staleChunksError } = await supabase
      .from("document_chunks")
      .delete()
      .eq("user_id", auth.userId)
      .eq("document_id", document.id)
      .gte("chunk_index", chunks.length);
    if (staleChunksError) {
      console.warn("Could not remove stale document chunks:", staleChunksError.message);
    }

    // Final per-page checkpoint (feature-detected): meaningful progress +
    // recovery state instead of one opaque processing flag.
    if (pages?.length) {
      await upsertPageStatuses(
        supabase,
        auth.userId,
        document.id,
        [...byPage.entries()].map(([pageNumber, stats]) => ({
          documentId: document.id,
          pageNumber,
          status: stats.allEmbedded ? ("embedded" as const) : ("chunked" as const),
          chunkCount: stats.chunkCount,
          extractedChars: stats.chars,
          retryCount: 0,
          error: null,
        }))
      );
    }
    const ragStatus = embeddedCount === chunks.length && !extractionTruncated ? "indexed" : "partial";
    const ragError = extractionTruncated
      ? "Extraction reached the provider output limit; later pages may be missing."
      : embeddedCount !== chunks.length
        ? "Some chunks could not be embedded."
        : null;
    const { error: statusError } = await supabase
      .from("study_documents")
      .update({ content, rag_status: ragStatus, rag_error: ragError })
      .eq("id", document.id)
      .eq("user_id", auth.userId);
    if (statusError) {
      console.warn("Could not update document indexing status:", statusError.message);
    }

    if (job) {
      const fullyIndexed = ragStatus === "indexed";
      await setJobStatus(supabase, job.id, fullyIndexed ? "completed" : "failed", {
        lastError: fullyIndexed ? null : ragError,
        completedPages: pages?.length ?? undefined,
      });
      await setDocumentProcessingState(supabase, document.id, {
        status: fullyIndexed ? "ready" : "partial",
        completedAt: new Date().toISOString(),
      });
    }

    return NextResponse.json({
      documentId: document.id,
      chunks: chunks.length,
      embeddedChunks: embeddedCount,
      status: ragStatus,
      truncated: extractionTruncated,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Document indexing failed.";
    await markFailed(supabase, document.id, auth.userId, message);
    await failJob(message);
    console.error("RAG document ingestion failed:", message);
    return NextResponse.json({ error: "Could not extract or index this document." }, { status: 502 });
  }
}

async function extractPdfText(
  supabase: NonNullable<ReturnType<typeof createUserSupabaseClient>>,
  storageKey: string,
  filename: string,
  userId: string,
  signal: AbortSignal
): Promise<{ text: string; pages: PdfPageText[]; truncated: boolean }> {
  const bucketPrefix = "study-files/";
  const path = storageKey.startsWith(bucketPrefix) ? storageKey.slice(bucketPrefix.length) : storageKey;
  if (!path || path.startsWith("/") || path.split("/")[0] !== userId) {
    throw new Error("The document storage path does not belong to the authenticated user.");
  }

  const { data: file, error } = await supabase.storage.from("study-files").download(path);
  if (error || !file) throw new Error("Could not download the private study document.");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`Documents larger than ${MAX_UPLOAD_LABEL} cannot be indexed.`);
  }

  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const result = await extractPdfTextFromBase64(data, filename, { signal });
  return { text: result.text, pages: result.pages, truncated: result.truncated };
}

async function extractStoredDocumentText(
  supabase: NonNullable<ReturnType<typeof createUserSupabaseClient>>,
  storageKey: string,
  filename: string,
  mimeType: string,
  userId: string
): Promise<string> {
  const bucketPrefix = "study-files/";
  const path = storageKey.startsWith(bucketPrefix) ? storageKey.slice(bucketPrefix.length) : storageKey;
  if (!path || path.startsWith("/") || path.split("/")[0] !== userId) {
    throw new Error("The document storage path does not belong to the authenticated user.");
  }
  const { data: file, error } = await supabase.storage.from("study-files").download(path);
  if (error || !file) throw new Error("Could not download the private study document.");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`Documents larger than ${MAX_UPLOAD_LABEL} cannot be indexed.`);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (isOfficeAttachment(filename, mimeType)) {
    return extractOfficeTextFromBase64(buffer.toString("base64"), filename).trim();
  }
  const decoded = buffer.toString("utf8");
  return decoded.includes("\u0000") ? "" : decoded.trim();
}

async function markFailed(
  supabase: NonNullable<ReturnType<typeof createUserSupabaseClient>>,
  documentId: string,
  userId: string,
  message: string
) {
  const safeMessage = message.replace(/(AIza[\w-]{20,}|gsk_[\w-]+)/g, "[redacted]").slice(0, 300);
  await supabase
    .from("study_documents")
    .update({ rag_status: "failed", rag_error: safeMessage })
    .eq("id", documentId)
    .eq("user_id", userId);
}
