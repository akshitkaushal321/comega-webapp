import { Subject, StudyDocument, StudyOutput } from "@/types";
import { supabase, isRemoteEnabled, getRemoteUserId } from "@/lib/supabase";
import { STORAGE_KEYS } from "./starter-data";
import {
  getStoredSubjects as getSubjectsFromStarter,
  getStoredDocuments as getDocsFromStarter,
  getSubjectById as getSubjectFromStarter,
  saveNewSubject as saveSubjectToStarter,
  addDocumentToSubject as addDocToStarter,
  deleteDocumentFromStore as deleteDocFromStarter,
  deleteSubject as deleteSubjectFromStarter,
} from "./starter-data";

/**
 * Format bytes into human-readable string (e.g. "3.2 MB")
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const writeLocal = (key: string, value: unknown) => {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Quota/full storage must never break sync flows — server copy (when
      // signed in) remains authoritative and re-syncs on next login.
      console.warn("Could not cache library data locally:", error);
    }
  }
};

/* ─── Remote persistence (signed-in only; guests stay on localStorage) ──── */

function subjectRow(subject: Subject, userId: string) {
  return {
    id: subject.id,
    user_id: userId,
    title: subject.title,
    code: subject.code ?? null,
    description: subject.description ?? null,
    color: subject.color ?? null,
    document_count: subject.documentCount ?? 0,
    created_at: subject.createdAt,
  };
}

function dataUrlToBytes(url: string): Uint8Array | null {
  const match = url.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) return null;
  const binary = atob(match[2].replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Best-effort RAG indexing for a remotely mirrored document (parity with
 * mobile). The ingest route chunks + embeds into the shared
 * `document_chunks` table both apps read. Failures only warn: the document
 * stays usable via the client-sent subject-context excerpt path.
 */
async function triggerRagIngest(documentId: string, subjectId: string): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    const res = await fetch("/api/rag/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ documentId, subjectId }),
    });
    if (!res.ok) console.warn("RAG ingest unavailable for document:", documentId, res.status);
  } catch (err) {
    console.warn("RAG ingest trigger failed:", err);
  }
}

/** Mirror one local document to study_documents (+ storage) and index it for RAG. */
async function mirrorDocumentRemotely(doc: StudyDocument, userId: string): Promise<void> {
  const subject = getSubjectsFromStarter().find((s) => s.id === doc.subjectId);
  if (subject) {
    const { error } = await supabase.from("subjects").upsert(subjectRow(subject, userId));
    if (error) console.warn("Could not mirror subject for document ingest:", error.message);
  }
  let storageKey: string | null = (doc.storageKey && doc.storageKey !== `docs/${doc.filename}` ? doc.storageKey : null);
  const bytes = doc.fileUrl ? dataUrlToBytes(doc.fileUrl) : null;
  if (bytes && !storageKey) {
    const path = `${userId}/${doc.subjectId}/${doc.filename}`;
    const { error } = await supabase.storage.from("study-files").upload(path, bytes, {
      contentType: doc.mimeType || "application/octet-stream",
      upsert: true,
    });
    if (!error) storageKey = `study-files/${path}`;
  }
  const { error } = await supabase.from("study_documents").upsert({
    id: doc.id,
    user_id: userId,
    subject_id: doc.subjectId,
    filename: doc.filename,
    storage_key: storageKey,
    file_url: null,
    mime_type: doc.mimeType || "text/plain",
    file_size: doc.fileSize || 0,
    status: doc.status || "ready",
    page_count: doc.pageCount ?? 1,
    content: doc.content ?? null,
    created_at: doc.createdAt,
  });
  if (error) {
    console.warn("Could not mirror document remotely:", error.message);
    return;
  }
  if (doc.content?.trim() || storageKey) {
    await triggerRagIngest(doc.id, doc.subjectId);
  }
}

/** One-time import of a guest's local library into the signed-in account. */
async function importLocalLibrary(userId: string): Promise<void> {
  if (typeof window === "undefined") return;
  const flag = `comega_remote_import_done_${userId}`;
  if (localStorage.getItem(flag)) return;

  const subjects = getStoredSubjects().filter((s) => s.id !== "general" && s.id !== "chat-only");
  const docs = getDocsFromStarter();
  const outputs = JSON.parse(localStorage.getItem(STORAGE_KEYS.OUTPUTS) || "[]") as StudyOutput[];
  if (!subjects.length && !docs.length && !outputs.length) {
    localStorage.setItem(flag, "1");
    return;
  }

  if (subjects.length) {
    const { error } = await supabase.from("subjects").upsert(subjects.map((s) => subjectRow(s, userId)));
    if (error) console.warn("Could not import subjects:", error.message);
  }

  for (const doc of docs) {
    let storageKey: string | null = null;
    const fileUrl: string | null = null;
    const bytes = doc.fileUrl ? dataUrlToBytes(doc.fileUrl) : null;
    if (bytes) {
      const path = `${userId}/${doc.subjectId}/${doc.filename}`;
      const { error } = await supabase.storage.from("study-files").upload(path, bytes, {
        contentType: doc.mimeType || "application/octet-stream",
        upsert: false,
      });
      if (!error) storageKey = `study-files/${path}`;
    }
    const { error } = await supabase.from("study_documents").upsert({
      id: doc.id,
      user_id: userId,
      subject_id: doc.subjectId,
      filename: doc.filename,
      storage_key: storageKey,
      file_url: fileUrl,
      mime_type: doc.mimeType || "text/plain",
      file_size: doc.fileSize || 0,
      status: doc.status || "ready",
      page_count: doc.pageCount ?? 1,
      content: doc.content ?? null,
      created_at: doc.createdAt,
    });
    if (error) {
      console.warn("Could not import document:", error.message);
    } else if (doc.content?.trim() || storageKey) {
      void triggerRagIngest(doc.id, doc.subjectId);
    }
  }

  if (outputs.length) {
    const { error } = await supabase.from("study_notes").upsert(
      outputs.map((o) => ({
        id: o.id,
        user_id: userId,
        subject_id: o.subjectId,
        title: o.title,
        content: o.content,
        type: o.type,
        source_message_id: o.sourceMessageId ?? null,
        source_document_id: o.sourceDocumentId ?? null,
        created_at: o.createdAt,
      }))
    );
    if (error) console.warn("Could not import notes:", error.message);
  }

  localStorage.setItem(flag, "1");
}

/**
 * Pull the signed-in user's library into the local cache so the synchronous
 * store APIs keep working. Guests keep their untouched localStorage data.
 */
export async function syncRemoteLibrary(userId: string): Promise<void> {
  if (typeof window === "undefined" || !isRemoteEnabled()) return;
  const [subjectResult, docResult, noteResult] = await Promise.all([
    supabase.from("subjects").select("*").eq("user_id", userId),
    supabase.from("study_documents").select("*").eq("user_id", userId),
    supabase.from("study_notes").select("*").eq("user_id", userId),
  ]);
  if (subjectResult.error || docResult.error || noteResult.error) {
    console.warn("Could not sync library:", subjectResult.error?.message || docResult.error?.message || noteResult.error?.message);
    return;
  }
  if (!subjectResult.data?.length) {
    await importLocalLibrary(userId);
    return;
  }

  const subjects: Subject[] = (subjectResult.data || []).map((r) => ({
    id: r.id,
    userId: r.user_id,
    title: r.title,
    code: r.code ?? undefined,
    description: r.description ?? undefined,
    color: r.color ?? undefined,
    documentCount: r.document_count ?? 0,
    createdAt: r.created_at,
  }));

  const documents = await Promise.all((docResult.data || []).map(async (r) => {
    let fileUrl = r.file_url ?? undefined;
    if (r.storage_key) {
      const path = String(r.storage_key).replace(/^study-files\//, "");
      const { data } = await supabase.storage.from("study-files").createSignedUrl(path, 3600);
      fileUrl = data?.signedUrl ?? fileUrl;
    }
    return {
      id: r.id,
      subjectId: r.subject_id,
      storageKey: r.storage_key,
      filename: r.filename,
      mimeType: r.mime_type,
      fileSize: r.file_size,
      status: r.status,
      pageCount: r.page_count ?? undefined,
      content: r.content ?? undefined,
      fileUrl,
      createdAt: r.created_at,
    } as StudyDocument;
  }));

  const outputs: StudyOutput[] = (noteResult.data || []).map((r) => ({
    id: r.id,
    subjectId: r.subject_id,
    title: r.title,
    content: r.content,
    type: r.type,
    sourceMessageId: r.source_message_id ?? undefined,
    sourceDocumentId: r.source_document_id ?? undefined,
    createdAt: r.created_at,
  })) as StudyOutput[];

  // Merge instead of replace: a just-uploaded local document whose remote
  // mirror is still pending must not vanish when remote rows already exist.
  const localSubjects = getStoredSubjects();
  const localDocuments = getDocsFromStarter();
  const localOutputs = JSON.parse(localStorage.getItem(STORAGE_KEYS.OUTPUTS) || "[]") as StudyOutput[];
  const mergeById = <T extends { id: string }>(remote: T[], local: T[]): T[] => {
    const byId = new Map(remote.map((item) => [item.id, item]));
    for (const item of local) if (!byId.has(item.id)) byId.set(item.id, item);
    return [...byId.values()];
  };
  writeLocal(STORAGE_KEYS.SUBJECTS, mergeById(subjects, localSubjects));
  writeLocal(STORAGE_KEYS.DOCUMENTS, mergeById(documents, localDocuments));
  writeLocal(STORAGE_KEYS.OUTPUTS, mergeById(outputs, localOutputs));
  window.dispatchEvent(new CustomEvent("comega_subjects_updated"));
  window.dispatchEvent(new CustomEvent("comega_documents_updated"));
  window.dispatchEvent(new CustomEvent("comega_outputs_updated"));
}

/* ─── Synchronous store API (unchanged for callers) ─────────────────────── */

export function getStoredSubjects(): Subject[] {
  return getSubjectsFromStarter();
}

export function getStoredDocuments(subjectId?: string): StudyDocument[] {
  return getDocsFromStarter(subjectId);
}

export function getSubjectById(id: string): Subject | undefined {
  return getSubjectFromStarter(id);
}

export function saveNewSubject(
  subject: Subject,
  initialDocs: StudyDocument[] = []
): Subject[] {
  const result = saveSubjectToStarter(subject, initialDocs);
  const userId = getRemoteUserId();
  if (isRemoteEnabled() && userId) {
    void supabase.from("subjects").upsert(subjectRow(subject, userId)).then(({ error }) => {
      if (error) console.warn("Could not save subject remotely:", error.message);
    });
    // Parity with mobile: initial documents are mirrored + indexed, not local-only.
    for (const doc of initialDocs) {
      void mirrorDocumentRemotely(doc, userId);
    }
  }
  return result;
}

export function addDocumentToSubject(doc: StudyDocument): StudyDocument[] {
  const result = addDocToStarter(doc);
  const userId = getRemoteUserId();
  if (isRemoteEnabled() && userId) {
    // Mirror to study_documents + index for RAG so signed-in uploads are
    // retrievable by the shared backend (previously localStorage-only).
    void mirrorDocumentRemotely(doc, userId);
  }
  return result;
}

/**
 * Creates or updates a subject (used by the CUIMS syllabus import).
 *
 * Writes the local cache first so the Library updates instantly, then mirrors
 * to Supabase for signed-in users. New optional fields (semester, syllabus)
 * live on the Subject object and are preserved in the local cache; the remote
 * row keeps the existing columns only.
 */
export function upsertImportedSubject(subject: Subject): Subject[] {
  if (typeof window === "undefined") return [subject];
  const currentSubjects = getStoredSubjects();
  const index = currentSubjects.findIndex((existing) => existing.id === subject.id);
  const updatedSubjects =
    index >= 0
      ? currentSubjects.map((existing, i) => (i === index ? subject : existing))
      : [subject, ...currentSubjects];
  try {
    localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(updatedSubjects));
    window.dispatchEvent(new CustomEvent("comega_subjects_updated"));
  } catch (error) {
    console.warn("Could not cache imported subject locally:", error);
  }

  const userId = getRemoteUserId();
  if (isRemoteEnabled() && userId) {
    void supabase.from("subjects").upsert(subjectRow(subject, userId)).then(({ error }) => {
      if (error) console.warn("Could not save imported subject remotely:", error.message);
    });
  }
  return updatedSubjects;
}

export function deleteDocumentFromStore(docId: string): StudyDocument[] {
  const result = deleteDocFromStarter(docId);
  const userId = getRemoteUserId();
  if (isRemoteEnabled() && userId) {
    void supabase.from("study_documents").delete().eq("id", docId).eq("user_id", userId);
  }
  return result;
}

export function deleteSubject(subjectId: string): Subject[] {
  const result = deleteSubjectFromStarter(subjectId);
  const userId = getRemoteUserId();
  if (isRemoteEnabled() && userId) {
    void supabase.from("subjects").delete().eq("id", subjectId).eq("user_id", userId);
  }
  return result;
}
