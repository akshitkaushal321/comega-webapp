/**
 * Commits a reviewed CUIMS syllabus import into the Subject Library.
 *
 * Reuses the existing architecture end to end:
 * - subjects              → upsertImportedSubject (local cache + Supabase)
 * - study-files bucket    → saveFileToLibrary (original document preserved)
 * - study_documents table → per-subject syllabus text + original file
 * - /api/rag/ingest       → triggered inside saveFileToLibrary
 *
 * Nothing here talks to CUIMS. The student supplies the document.
 */

import type { ImportedSubjectDraft, Subject } from "@/types";
import { getStoredSubjects, upsertImportedSubject } from "@/lib/subject-store";
import { getSubjectColorAt } from "@/lib/ui/subject-color";
import { saveFileToLibrary } from "@/lib/library-service";
import { syllabusOutlineText } from "@/lib/syllabus/parse-syllabus";

/** Caps how much source text is embedded per subject document. */
const MAX_SOURCE_TEXT_CHARS = 20_000;

export interface CommitImportResult {
  createdSubjects: number;
  updatedSubjects: number;
  documentsSaved: number;
  originalPreserved: boolean;
  failures: string[];
}

export interface CommitImportParams {
  drafts: ImportedSubjectDraft[];
  /** The original uploaded file, when the student uploaded one. */
  originalFile?: File | null;
  /** Plain text of the syllabus (used for the original when no file exists). */
  originalText?: string;
  userId?: string;
  onProgress?: (message: string) => void;
}

function sanitizeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60) || "syllabus";
}

function buildSubject(
  draft: ImportedSubjectDraft,
  index: number,
  userId: string,
  existing?: Subject
): Subject {
  const units = draft.units.filter((unit) => unit.title.trim() || unit.topics.length > 0);
  return {
    id: existing?.id ?? `sub-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    userId,
    title: draft.title.trim() || "Imported Subject",
    code: draft.code?.trim() || undefined,
    description:
      draft.description?.trim() ||
      (units.length
        ? `${units.length} unit${units.length === 1 ? "" : "s"} imported from CUIMS syllabus.`
        : "Imported from CUIMS syllabus."),
    color: existing?.color ?? getSubjectColorAt(getStoredSubjects().length + index),
    documentCount: existing?.documentCount ?? 0,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    semester: draft.semester?.trim() || existing?.semester,
    syllabus: { units },
  };
}

/**
 * Creates/updates the selected subjects, stores each subject's syllabus text
 * (which the RAG pipeline indexes), and preserves the original document once.
 */
export async function commitSyllabusImport({
  drafts,
  originalFile,
  originalText,
  userId,
  onProgress,
}: CommitImportParams): Promise<CommitImportResult> {
  const selected = drafts.filter((draft) => draft.selected);
  const result: CommitImportResult = {
    createdSubjects: 0,
    updatedSubjects: 0,
    documentsSaved: 0,
    originalPreserved: false,
    failures: [],
  };
  if (!selected.length) return result;

  const existingSubjects = getStoredSubjects();
  const savedSubjectIds: string[] = [];

  for (const [index, draft] of selected.entries()) {
    const existing = draft.existingSubjectId
      ? existingSubjects.find((subject) => subject.id === draft.existingSubjectId)
      : undefined;
    const subject = buildSubject(draft, index, userId || "usr-1", existing);

    try {
      onProgress?.(`Saving ${subject.title}…`);
      upsertImportedSubject(subject);
      savedSubjectIds.push(subject.id);
      if (existing) result.updatedSubjects += 1;
      else result.createdSubjects += 1;

      const sourceText = draft.sourceText?.slice(0, MAX_SOURCE_TEXT_CHARS) ?? "";
      const outline = `${syllabusOutlineText(draft)}${sourceText ? `\n\n--- Extracted syllabus text ---\n${sourceText}` : ""}`;
      const saved = await saveFileToLibrary({
        filename: `${draft.code ? `${draft.code} ` : ""}${subject.title} — CUIMS Syllabus.txt`,
        content: outline,
        subjectId: subject.id,
        mimeType: "text/plain",
        userId,
      });
      if (saved.success) result.documentsSaved += 1;
      else if (saved.error) result.failures.push(`${subject.title}: ${saved.error}`);
    } catch (error) {
      result.failures.push(
        `${subject.title}: ${error instanceof Error ? error.message : "import failed"}`
      );
    }
  }

  // Preserve the original document once, attached to the first saved subject.
  const pinnedSubjectId = savedSubjectIds[0];
  if (pinnedSubjectId) {
    try {
      if (originalFile) {
        onProgress?.("Preserving the original document…");
        const saved = await saveFileToLibrary({
          id: `doc-cuims-${Date.now().toString(36)}-original`,
          filename: `CUIMS — ${originalFile.name}`.slice(0, 120),
          content: originalFile,
          subjectId: pinnedSubjectId,
          mimeType: originalFile.type || "application/octet-stream",
          userId,
        });
        result.originalPreserved = saved.success;
        if (saved.success) result.documentsSaved += 1;
      } else if (originalText?.trim()) {
        onProgress?.("Saving the pasted syllabus…");
        const saved = await saveFileToLibrary({
          id: `doc-cuims-${Date.now().toString(36)}-original`,
          filename: `CUIMS — pasted syllabus ${sanitizeFilename(selected[0].title)}.txt`,
          content: originalText,
          subjectId: pinnedSubjectId,
          mimeType: "text/plain",
          userId,
        });
        result.originalPreserved = saved.success;
        if (saved.success) result.documentsSaved += 1;
      }
    } catch (error) {
      result.failures.push(
        `Original document: ${error instanceof Error ? error.message : "save failed"}`
      );
    }
  }

  return result;
}
