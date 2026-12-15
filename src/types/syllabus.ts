/**
 * Syllabus structure shared by the manual "Add Subject" builder and the
 * student-initiated "Import Subjects from CUIMS" flow.
 *
 * Comega never logs into CUIMS and never handles CUIMS credentials — these
 * types only describe syllabus content the student already has.
 */

export interface SyllabusSubtopic {
  id: string;
  title: string;
}

export interface SyllabusTopic {
  id: string;
  title: string;
  subtopics: SyllabusSubtopic[];
}

export interface SyllabusUnit {
  id: string;
  title: string;
  topics: SyllabusTopic[];
}

export interface SyllabusStructure {
  units: SyllabusUnit[];
}

/** A subject as extracted/edited from a syllabus document, before saving. */
export interface ParsedSubject {
  title: string;
  code?: string;
  semester?: string;
  description?: string;
  units: SyllabusUnit[];
}

/** What the parse API returns (no persistence, no user state). */
export interface SyllabusParseResponse {
  text: string;
  subjects: ParsedSubject[];
  usedAi: boolean;
  warnings: string[];
}

/** A draft row in the editable import preview. */
export interface ImportedSubjectDraft extends ParsedSubject {
  /** Client-side draft id (not the saved subject id). */
  id: string;
  /** The subject's own slice of the syllabus text, indexed for RAG. */
  sourceText?: string;
  selected: boolean;
  /** When an existing subject matches, its id — import becomes an update. */
  existingSubjectId?: string;
  action: "create" | "update";
}
