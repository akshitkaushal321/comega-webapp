import { getApiAuthHeaders } from "@/lib/api-auth-client";
import { isRemoteEnabled, supabase } from "@/lib/supabase";
import { StudyDocument, StudyOutput, StudyOutputType } from "@/types";
import {
  getStoredOutputs,
  saveStoredOutput,
  getStoredDocuments,
  addDocumentToSubject,
  getSubjectById,
  STARTER_SUBJECT,
} from "@/lib/starter-data";
import { recordIntelligenceEvent } from "@/lib/intelligence-sharing";
import { validateUploadSize } from "@/lib/documents/limits";
import { publishLibraryEvent } from "@/lib/cpie/library-events-client";
import { isTemporaryDashboardEnabled } from "@/lib/services/temporary-dashboard";

// In-flight request deduplication map to prevent repeated simultaneous clicks
const inFlightSaves = new Map<string, Promise<unknown>>();

/* ─── 1. Note Saving & Deduplication ───────────────────────────────────── */

export interface SaveNoteParams {
  id?: string;
  title: string;
  content: string;
  subjectId: string;
  type?: StudyOutputType;
  sourceMessageId?: string;
  sourceDocumentId?: string;
  userId?: string;
}

export interface SaveResult<T> {
  success: boolean;
  data: T;
  isDuplicate?: boolean;
  error?: string;
}

/**
 * Removes a subject's remote files and records for the authenticated user.
 * Local Library state is removed by the caller after this succeeds.
 */
export async function deleteSubjectResources({
  subjectId,
  userId,
}: {
  subjectId: string;
  userId?: string;
}): Promise<SaveResult<{ subjectId: string }>> {
  if (!subjectId.trim()) {
    return { success: false, data: { subjectId }, error: "A subject is required." };
  }

  // Local-only sessions have no remote records to clean up.
  if (!isRemoteEnabled() || !userId) {
    return { success: true, data: { subjectId } };
  }

  try {
    const { data: documents, error: documentLookupError } = await supabase
      .from("study_documents")
      .select("storage_key")
      .eq("user_id", userId)
      .eq("subject_id", subjectId);

    if (documentLookupError) throw documentLookupError;

    const storagePaths = (documents ?? [])
      .map((document) => {
        const key = typeof document.storage_key === "string" ? document.storage_key : "";
        const path = key.startsWith("study-files/") ? key.slice("study-files/".length) : key;
        // Only remove files stored in the authenticated user's folder.
        return path.startsWith(`${userId}/`) ? path : null;
      })
      .filter((path): path is string => path !== null);

    if (storagePaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from("study-files")
        .remove(storagePaths);
      if (storageError) throw storageError;
    }

    const { error: documentsError } = await supabase
      .from("study_documents")
      .delete()
      .eq("user_id", userId)
      .eq("subject_id", subjectId);
    if (documentsError) throw documentsError;

    const { error: notesError } = await supabase
      .from("study_notes")
      .delete()
      .eq("user_id", userId)
      .eq("subject_id", subjectId);
    if (notesError) throw notesError;

    const { error: subjectError } = await supabase
      .from("subjects")
      .delete()
      .eq("user_id", userId)
      .eq("id", subjectId);
    if (subjectError) throw subjectError;

    return { success: true, data: { subjectId } };
  } catch (error) {
    console.error("deleteSubjectResources failed:", error);
    return {
      success: false,
      data: { subjectId },
      error: error instanceof Error ? error.message : "Could not remove this subject's files and notes.",
    };
  }
}

/**
 * Saves a note explicitly chosen by the user to Subject Library -> Notes.
 * Automatically prevents duplicate saves from double-clicks or retries.
 */
export async function saveNoteToLibrary({
  id,
  title,
  content,
  subjectId,
  type = "note",
  sourceMessageId,
  sourceDocumentId,
  userId,
}: SaveNoteParams): Promise<SaveResult<StudyOutput>> {
  const noteId = id || (sourceMessageId ? `note-${sourceMessageId}` : `note-${Date.now()}`);
  const dedupeKey = `note:${userId || "guest"}:${noteId}`;

  // If a save operation for this note is currently executing, reuse that promise
  if (inFlightSaves.has(dedupeKey)) {
    return inFlightSaves.get(dedupeKey) as Promise<SaveResult<StudyOutput>>;
  }

  const savePromise = (async (): Promise<SaveResult<StudyOutput>> => {
    try {
      // Check existing local notes to prevent duplicate entries
      const existingLocal = getStoredOutputs().find(
        (o) =>
          o.id === noteId ||
          (sourceMessageId && o.sourceMessageId === sourceMessageId && o.subjectId === subjectId)
      );

      if (existingLocal) {
        return { success: true, data: existingLocal, isDuplicate: true };
      }

      const cleanTitle = title.trim() || "Untitled Note";
      const cleanContent = content.trim();
      const targetSubjectId = subjectId || STARTER_SUBJECT.id;
      const subjectTitle = getSubjectById(targetSubjectId)?.title || STARTER_SUBJECT.title;
      const now = new Date().toISOString();

      const newNote: StudyOutput = {
        id: noteId,
        subjectId: targetSubjectId,
        title: cleanTitle,
        type,
        content: cleanContent,
        sourceMessageId,
        sourceDocumentId,
        createdAt: now,
      };

      // 1. If Supabase is configured and authenticated, save to Supabase
      if (isRemoteEnabled() && userId) {
        try {
          const { error: dbError } = await supabase.from("study_notes").upsert({
            id: noteId,
            user_id: userId,
            subject_id: targetSubjectId,
            title: cleanTitle,
            content: cleanContent,
            type,
            source_message_id: sourceMessageId,
            source_document_id: sourceDocumentId,
            created_at: now,
          });

          if (dbError) {
            console.warn("Supabase study_notes insert warning:", dbError.message);
          }
        } catch (dbErr) {
          console.warn("Could not reach Supabase for study_notes, using local persistence:", dbErr);
        }
      }

      // 2. Persist to local store and dispatch reactive events
      saveStoredOutput(newNote);
      if (userId || isTemporaryDashboardEnabled) {
        void recordIntelligenceEvent({
          userId,
          type: "note_saved",
          subjectId: targetSubjectId,
          resourceId: noteId,
          idempotencyKey: `note:${noteId}`,
          metadata: { title: cleanTitle, type, subjectTitle },
        });
        void publishLibraryEvent({ userId, type: "note_created", subjectId: targetSubjectId, resourceId: noteId, idempotencyKey: `note:${noteId}`, metadata: { title: cleanTitle, type, contentLength: cleanContent.length, subjectTitle } });
      }

      return { success: true, data: newNote, isDuplicate: false };
    } catch (err) {
      console.error("saveNoteToLibrary failed:", err);
      return {
        success: false,
        data: {
          id: noteId,
          subjectId,
          title,
          type,
          content,
          createdAt: new Date().toISOString(),
        },
        error: err instanceof Error ? err.message : "Failed to save note",
      };
    } finally {
      inFlightSaves.delete(dedupeKey);
    }
  })();

  inFlightSaves.set(dedupeKey, savePromise);
  return savePromise;
}

/* ─── 2. PDF & File Saving with Supabase Storage ────────────────────────── */

export interface SaveFileParams {
  id?: string;
  filename: string;
  content: string | Blob;
  subjectId: string;
  mimeType?: string;
  userId?: string;
  pageCount?: number;
}

/**
 * Saves a generated PDF or supported file into Supabase Storage and Subject Library -> Files.
 * Preserves the actual file binary and generates download/preview capabilities.
 */
export async function saveFileToLibrary({
  id,
  filename,
  content,
  subjectId,
  mimeType,
  userId,
  pageCount,
}: SaveFileParams): Promise<SaveResult<StudyDocument>> {
  const docId = id || `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const dedupeKey = `file:${userId || "guest"}:${docId}:${filename}`;

  if (inFlightSaves.has(dedupeKey)) {
    return inFlightSaves.get(dedupeKey) as Promise<SaveResult<StudyDocument>>;
  }

  const savePromise = (async (): Promise<SaveResult<StudyDocument>> => {
    try {
      // Check existing documents
      const existing = getStoredDocuments().find(
        (d) => d.id === docId || (d.filename === filename && d.subjectId === subjectId)
      );
      if (existing) {
        return { success: true, data: existing, isDuplicate: true };
      }

      const targetSubject = getSubjectById(subjectId) || STARTER_SUBJECT;
      const isPdf = filename.toLowerCase().endsWith(".pdf") || mimeType === "application/pdf";
      const resolvedMime = mimeType || (isPdf ? "application/pdf" : "text/markdown");

      if (isPdf && !(content instanceof Blob)) {
        throw new Error("Saving generated PDFs is temporarily unavailable. Upload an existing PDF file instead.");
      }

      let fileBlob: Blob;
      const rawTextContent = typeof content === "string" ? content : "";

      if (content instanceof Blob) {
        fileBlob = content;
      } else {
        fileBlob = new Blob([content], { type: `${resolvedMime};charset=utf-8` });
      }

      const fileSize = fileBlob.size;
      const sizeCheck = validateUploadSize(fileSize, filename);
      if (!sizeCheck.ok) {
        return {
          success: false,
          data: {
            id: docId,
            subjectId,
            storageKey: `local/${docId}`,
            filename,
            mimeType: "application/pdf",
            fileSize,
            status: "failed",
            createdAt: new Date().toISOString(),
            error: sizeCheck.error,
          },
          error: sizeCheck.error,
        };
      }
      const calcPages = pageCount || Math.max(1, Math.ceil(rawTextContent.length / 2400));
      const now = new Date().toISOString();

      let storageKey = `local/${docId}/${filename}`;
      let publicFileUrl: string | undefined = undefined;

      // Upload to Supabase Storage if configured and user is signed in
      if (isRemoteEnabled() && userId) {
        try {
          const path = `${userId}/${docId}-${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
          const { error: uploadError } = await supabase.storage
            .from("study-files")
            .upload(path, fileBlob, {
              contentType: resolvedMime,
              upsert: true,
            });

          if (!uploadError) {
            storageKey = `study-files/${path}`;
            // Private bucket: use a time-limited signed URL, never a public one.
            const { data: urlData } = await supabase.storage
              .from("study-files")
              .createSignedUrl(path, 60 * 60);
            publicFileUrl = urlData?.signedUrl;

            // Also record in database
            await supabase.from("study_documents").upsert({
              id: docId,
              user_id: userId,
              subject_id: targetSubject.id,
              filename,
              storage_key: storageKey,
              file_url: null,
              mime_type: resolvedMime,
              file_size: fileSize,
              status: "ready",
              page_count: calcPages,
              content: rawTextContent || undefined,
              created_at: now,
            });

            // Index the verified remote copy so tutor retrieval reads the same
            // chunks that both apps share. Failures are logged, never hidden:
            // the answer path reports degraded knowledge separately.
            if (rawTextContent.trim() || isPdf) {
              void (async () => {
                try {
                  const res = await fetch("/api/rag/ingest", {
                    method: "POST",
                    headers: await getApiAuthHeaders({ "Content-Type": "application/json" }),
                    body: JSON.stringify({ documentId: docId, subjectId: targetSubject.id }),
                  });
                  if (!res.ok) {
                    const detail = await res.json().catch(() => null);
                    console.warn(
                      "Study document saved, but RAG indexing did not complete:",
                      detail?.error || res.status
                    );
                  }
                } catch (error) {
                  console.warn("Study document saved, but RAG indexing could not be reached:", error);
                }
              })();
            }
          } else {
            console.warn("Storage upload warning, falling back to local:", uploadError.message);
          }
        } catch (storageErr) {
          console.warn("Supabase Storage unreachable, using local storage:", storageErr);
        }
      }

      const newDoc: StudyDocument = {
        id: docId,
        subjectId: targetSubject.id,
        storageKey,
        filename,
        mimeType: resolvedMime,
        fileSize,
        status: "ready",
        pageCount: calcPages,
        createdAt: now,
        fileUrl: publicFileUrl,
        content: rawTextContent || undefined,
      };

      // Add to local store and update file counts
      addDocumentToSubject(newDoc);
      if (isPdf && (userId || isTemporaryDashboardEnabled)) {
        void recordIntelligenceEvent({
          userId,
          type: "pdf_saved",
          subjectId: targetSubject.id,
          resourceId: docId,
          idempotencyKey: `pdf:${docId}`,
          metadata: {
            filename,
            fileSize,
            pageCount: calcPages,
            subjectTitle: targetSubject.title,
          },
        });
      }
      if (userId || isTemporaryDashboardEnabled) void publishLibraryEvent({ userId, type: isPdf ? "pdf_saved" : "file_uploaded", subjectId: targetSubject.id, resourceId: docId, idempotencyKey: `library-file:${docId}`, metadata: { filename, mimeType: resolvedMime, fileSize, pageCount: calcPages, subjectTitle: targetSubject.title } });

      return { success: true, data: newDoc, isDuplicate: false };
    } catch (err) {
      console.error("saveFileToLibrary failed:", err);
      return {
        success: false,
        data: {
          id: docId,
          subjectId,
          storageKey: `local/${docId}`,
          filename,
          mimeType: "application/pdf",
          fileSize: 0,
          status: "failed",
          createdAt: new Date().toISOString(),
        },
        error: err instanceof Error ? err.message : "Failed to save file",
      };
    } finally {
      inFlightSaves.delete(dedupeKey);
    }
  })();

  inFlightSaves.set(dedupeKey, savePromise);
  return savePromise;
}

/* ─── 3. Fetching with Sync ─────────────────────────────────────────────── */

export async function fetchLibraryNotes(
  subjectId?: string,
  userId?: string
): Promise<StudyOutput[]> {
  const localNotes = getStoredOutputs(subjectId);

  if (!isRemoteEnabled() || !userId) {
    return localNotes;
  }

  try {
    let query = supabase
      .from("study_notes")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (subjectId) {
      query = query.eq("subject_id", subjectId);
    }

    const { data, error } = await query;
    if (error || !data) {
      return localNotes;
    }

    // Merge remote and local without duplicate IDs
    const remoteNotes: StudyOutput[] = data.map((r) => ({
      id: r.id,
      subjectId: r.subject_id,
      title: r.title,
      type: r.type,
      content: r.content,
      sourceMessageId: r.source_message_id,
      sourceDocumentId: r.source_document_id,
      createdAt: r.created_at,
    }));

    const mergedMap = new Map<string, StudyOutput>();
    localNotes.forEach((n) => mergedMap.set(n.id, n));
    remoteNotes.forEach((n) => mergedMap.set(n.id, n));

    return Array.from(mergedMap.values());
  } catch {
    return localNotes;
  }
}

export async function fetchLibraryDocuments(
  subjectId?: string,
  userId?: string
): Promise<StudyDocument[]> {
  const localDocs = getStoredDocuments(subjectId);

  if (!isRemoteEnabled() || !userId) {
    return localDocs;
  }

  try {
    let query = supabase
      .from("study_documents")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (subjectId) {
      query = query.eq("subject_id", subjectId);
    }

    const { data, error } = await query;
    if (error || !data) {
      return localDocs;
    }

    const remoteDocs: StudyDocument[] = data.map((r) => ({
      id: r.id,
      subjectId: r.subject_id,
      storageKey: r.storage_key,
      filename: r.filename,
      mimeType: r.mime_type,
      fileSize: Number(r.file_size) || 0,
      status: r.status,
      pageCount: r.page_count,
      fileUrl: r.file_url,
      content: r.content,
      createdAt: r.created_at,
    }));

    const mergedMap = new Map<string, StudyDocument>();
    localDocs.forEach((d) => mergedMap.set(d.id, d));
    remoteDocs.forEach((d) => mergedMap.set(d.id, d));

    return Array.from(mergedMap.values());
  } catch {
    return localDocs;
  }
}

let savedResourceIds: Set<string> | null = null;
let savedResourceListenersAttached = false;

export function isResourceSaved(id: string): boolean {
  if (typeof window === "undefined") return false;

  if (!savedResourceListenersAttached) {
    const invalidate = () => {
      savedResourceIds = null;
    };
    window.addEventListener("comega_outputs_updated", invalidate);
    window.addEventListener("comega_documents_updated", invalidate);
    window.addEventListener("comega_data_initialized", invalidate);
    savedResourceListenersAttached = true;
  }

  if (!savedResourceIds) {
    savedResourceIds = new Set<string>();
    for (const note of getStoredOutputs()) {
      savedResourceIds.add(note.id);
      if (note.sourceMessageId) savedResourceIds.add(note.sourceMessageId);
    }
    for (const doc of getStoredDocuments()) savedResourceIds.add(doc.id);
  }

  return savedResourceIds.has(id);
}
