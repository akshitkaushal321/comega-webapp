import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeApiRequest, createUserSupabaseClient } from "@/lib/api-auth";
import { extractPdfTextFromBase64 } from "@/lib/ai/pdf-extract";
import { chunkDocumentText } from "@/lib/ai/rag/chunker";
import { generateBatchEmbeddings } from "@/lib/ai/rag/embeddings";

export const runtime = "nodejs";
export const maxDuration = 120;

const RequestSchema = z.object({
  documentId: z.string().trim().min(1).max(256),
  subjectId: z.string().trim().min(1).max(128),
}).strict();

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_DOCUMENT_CHARS = 400_000;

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
  const { documentId, subjectId } = parsed.data;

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
    .select("id, subject_id, filename, storage_key, mime_type, content")
    .eq("id", documentId)
    .eq("subject_id", subjectId)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (documentError) return NextResponse.json({ error: "Could not load the study document." }, { status: 503 });
  if (!document) return NextResponse.json({ error: "Study document not found." }, { status: 404 });

  try {
    let content = typeof document.content === "string" ? document.content.trim() : "";
    if (!content && document.mime_type === "application/pdf") {
      content = await extractPdfText(supabase, document.storage_key, document.filename, auth.userId, request.signal);
    }
    if (!content) {
      return NextResponse.json({ error: "No readable text was found in this document." }, { status: 422 });
    }
    content = content.slice(0, MAX_DOCUMENT_CHARS);

    const chunks = chunkDocumentText(content, document.id, subjectId, 1, {
      chunkSize: 800,
      chunkOverlap: 150,
      minChunkLength: 20,
    });
    if (!chunks.length) {
      return NextResponse.json(
        { error: "The document did not contain enough readable text to index." },
        { status: 422 }
      );
    }

    const embeddings = await generateBatchEmbeddings(
      chunks.map((chunk) => chunk.contextualContent || chunk.content)
    );
    const embeddedSoFar = embeddings.filter((embedding) => embedding?.length === 768).length;
    if (embeddedSoFar === 0) {
      // FTS-only indexing silently degrades retrieval — fail loudly instead
      // of upserting chunks with null embeddings.
      await markFailed(supabase, document.id, auth.userId, "Embedding provider returned no vectors.");
      return NextResponse.json(
        { error: "Document embeddings could not be generated. Please try again." },
        { status: 502 }
      );
    }
    const records = chunks.map((chunk, index) => ({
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
      embedding: embeddings[index]?.length === 768 ? embeddings[index] : null,
    }));

    const { error: upsertError } = await supabase
      .from("document_chunks")
      .upsert(records, { onConflict: "id" });
    if (upsertError) {
      await markFailed(supabase, document.id, auth.userId, upsertError.message);
      return NextResponse.json(
        { error: "Document indexing is unavailable. Check that the reviewed RAG schema is applied." },
        { status: 503 }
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

    const embeddedCount = embeddings.filter((embedding) => embedding?.length === 768).length;
    const ragStatus = embeddedCount === records.length ? "indexed" : "partial";
    const { error: statusError } = await supabase
      .from("study_documents")
      .update({ content, rag_status: ragStatus, rag_error: null })
      .eq("id", document.id)
      .eq("user_id", auth.userId);
    if (statusError) {
      console.warn("Could not update document indexing status:", statusError.message);
    }

    return NextResponse.json({
      documentId: document.id,
      chunks: records.length,
      embeddedChunks: embeddedCount,
      status: ragStatus,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Document indexing failed.";
    await markFailed(supabase, document.id, auth.userId, message);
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
): Promise<string> {
  const bucketPrefix = "study-files/";
  const path = storageKey.startsWith(bucketPrefix) ? storageKey.slice(bucketPrefix.length) : storageKey;
  if (!path || path.startsWith("/") || path.split("/")[0] !== userId) {
    throw new Error("The document storage path does not belong to the authenticated user.");
  }

  const { data: file, error } = await supabase.storage.from("study-files").download(path);
  if (error || !file) throw new Error("Could not download the private study document.");
  if (file.size > MAX_FILE_BYTES) throw new Error("PDFs larger than 12 MB cannot be indexed.");

  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const { text } = await extractPdfTextFromBase64(data, filename, { signal });
  return text;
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
