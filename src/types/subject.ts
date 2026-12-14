export interface Subject {
  id: string;
  userId: string;
  title: string;
  code?: string;
  description?: string;
  color?: string;
  createdAt: string;
  documentCount?: number;
  /** Semester label, e.g. "3" or "III". Optional and backward compatible. */
  semester?: string;
  /** Units/topics/subtopics — from manual entry or a CUIMS syllabus import. */
  syllabus?: import("./syllabus").SyllabusStructure;
}

export type DocumentStatus = "queued" | "processing" | "ready" | "failed";

export interface StudyDocument {
  id: string;
  subjectId: string;
  storageKey: string;
  filename: string;
  mimeType: string;
  fileSize: number;
  status: DocumentStatus;
  pageCount?: number;
  createdAt: string;
  error?: string;
  fileUrl?: string;
  content?: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  sequence: number;
  text: string;
  pageLocator: number | string;
  embedding?: number[];
}

export type StudyOutputType = "summary" | "note" | "flashcard" | "practice_draft";

export interface StudyOutput {
  id: string;
  subjectId: string;
  title: string;
  type: StudyOutputType;
  content: string;
  sourceMessageId?: string;
  sourceDocumentId?: string;
  createdAt: string;
}
