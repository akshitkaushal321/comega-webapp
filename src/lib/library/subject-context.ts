/**
 * lib/library/subject-context.ts
 *
 * Turns the documents stored for ONE subject into the `subjectContext` payload
 * accepted by POST /api/tutor.
 *
 * Rules that matter:
 * - Only files belonging to the given subject are ever included, so two subjects
 *   can never bleed into each other's answers.
 * - Only real extracted content is sent (text/DOCX/PPTX body, or the PDF bytes).
 *   File names alone are never treated as content.
 * - Every budget below mirrors the server-side Zod schema in app/api/tutor/route.ts.
 * - Files that cannot be read are reported back so the UI can say so plainly,
 *   instead of silently pretending they were analysed.
 */

import type { StudyDocument, Subject } from "@/types";

export interface SubjectContextFile {
  name: string;
  mimeType: string;
  /** Extracted plain text (text/code/DOCX/PPTX). */
  content?: string;
  /** Base64 DataURL (PDFs only). */
  fileUrl?: string;
}

export interface SubjectContextPayload {
  subjectId: string;
  subjectTitle: string;
  files: SubjectContextFile[];
}

export interface SkippedSubjectFile {
  name: string;
  reason: string;
}

export interface SubjectContextResult {
  payload: SubjectContextPayload;
  /** Names of files whose content was actually attached. */
  includedFiles: string[];
  /** Files that exist in the subject but could not contribute context. */
  skipped: SkippedSubjectFile[];
  textChars: number;
  pdfCount: number;
}

export const SUBJECT_CONTEXT_LIMITS = {
  /** Hard cap from the API schema (SubjectContextSchema.files.max). */
  maxFiles: 10,
  /** Per-file cap from the API schema (SubjectFileSchema.content.max). */
  maxCharsPerFile: 60_000,
  /** Total text budget; the route also caps the combined text at 80k chars. */
  maxCombinedChars: 78_000,
  /**
   * What we actually send per turn. Groq's free tier allows 8,000 tokens per
   * minute; sending whole documents pushed every request into a 429 and a
   * 20-second retry stall. We send the passages most relevant to the question.
   */
  promptCharsPerFile: 5_000,
  promptCombinedChars: 10_000,
  /** Sending many PDFs at once is slow and expensive, so allow two at a time. */
  maxPdfFiles: 2,
  /** Keeps the JSON request body in a sane range. */
  maxCombinedDataUrlChars: 10_000_000,
} as const;

function isPdfDocument(doc: StudyDocument): boolean {
  return doc.mimeType === "application/pdf" || /\.pdf$/i.test(doc.filename);
}

export const DEFAULT_UNREADABLE_REASON =
  "No readable text was extracted from this file. Re-upload it as PDF, DOCX, PPTX, TXT or Markdown.";

const EXCERPT_STOP_WORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "all", "any", "can", "had", "her", "was", "one",
  "our", "out", "day", "get", "has", "him", "his", "how", "its", "may", "new", "now", "old", "see",
  "two", "way", "who", "boy", "did", "she", "use", "with", "from", "that", "this", "what", "when",
  "where", "which", "while", "about", "into", "over", "than", "then", "them", "they", "there",
  "these", "those", "does", "explain", "tell", "give", "according", "please", "answer", "question",
  "file", "files", "subject", "document", "documents", "chapter", "many", "much", "should", "would",
  "could", "have", "will", "your", "yours", "also", "just", "like", "make", "made", "more", "most",
]);

/** Keywords from the student's question, used to rank document passages. */
function getQuestionTerms(question?: string): string[] {
  if (!question) return [];
  const raw = question.toLowerCase().match(/[a-z0-9][a-z0-9+#.-]{2,}/g) ?? [];
  return [...new Set(raw)].filter((term) => !EXCERPT_STOP_WORDS.has(term)).slice(0, 24);
}

/** Splits text into paragraph-sized blocks, breaking very long paragraphs. */
function splitIntoBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (const part of text.split(/\n{2,}/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.length <= 2400) {
      blocks.push(trimmed);
      continue;
    }
    const sentences = trimmed.match(/[^.!?\n]+[.!?]*\n?/g) ?? [trimmed];
    let buffer = "";
    for (const sentence of sentences) {
      if (buffer && buffer.length + sentence.length > 2400) {
        blocks.push(buffer.trim());
        buffer = sentence;
      } else {
        buffer += sentence;
      }
    }
    if (buffer.trim()) blocks.push(buffer.trim());
  }
  return blocks;
}

/**
 * Keeps whole files when they are small, otherwise sends the passages that
 * share the most keywords with the question. Real extracted text is always
 * what gets sent — never titles or summaries.
 */
export function selectRelevantExcerpt(
  text: string,
  question: string | undefined,
  budget: number
): { text: string; excerpted: boolean } {
  if (text.length <= budget) return { text, excerpted: false };

  const terms = getQuestionTerms(question);
  const blocks = splitIntoBlocks(text);
  if (blocks.length <= 1 || terms.length === 0) {
    return { text: text.slice(0, budget), excerpted: true };
  }

  // Always keep the opening of the document so titles/headings survive.
  const chosen = new Set<number>();
  let used = 0;
  const headerBudget = Math.min(900, Math.floor(budget * 0.25));
  for (let i = 0; i < blocks.length && used < headerBudget; i += 1) {
    if (used + blocks[i].length > budget) break;
    chosen.add(i);
    used += blocks[i].length;
  }

  const scored = blocks
    .map((block, index) => {
      if (chosen.has(index)) return { index, score: -1 };
      const lower = block.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (lower.includes(term)) score += 1 + Math.min(term.length / 12, 1);
      }
      return { index, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);

  for (const entry of scored) {
    if (used + blocks[entry.index].length > budget) continue;
    chosen.add(entry.index);
    used += blocks[entry.index].length;
    if (used >= budget - 200) break;
  }

  // Pad around the chosen passages so headings and surrounding sentences are
  // not cut off mid-thought.
  let grew = true;
  while (grew && used < budget - 200) {
    grew = false;
    for (const index of [...chosen].sort((a, b) => a - b)) {
      for (const neighbor of [index - 1, index + 1]) {
        if (neighbor < 0 || neighbor >= blocks.length || chosen.has(neighbor)) continue;
        if (used + blocks[neighbor].length > budget) continue;
        chosen.add(neighbor);
        used += blocks[neighbor].length;
        grew = true;
        break;
      }
      if (used >= budget - 200) break;
    }
  }

  // If nothing matched, fall back to contiguous text from the start.
  if (chosen.size <= Math.min(blocks.length, 3) && used <= headerBudget) {
    return { text: text.slice(0, budget), excerpted: true };
  }

  const parts: string[] = [];
  let trimming = false;
  for (let i = 0; i < blocks.length; i += 1) {
    if (chosen.has(i)) {
      parts.push(blocks[i]);
      trimming = false;
    } else if (!trimming && parts.length > 0) {
      parts.push("[…]");
      trimming = true;
    }
  }

  const excerpt = parts.join("\n\n");
  if (!excerpt.trim()) return { text: text.slice(0, budget), excerpted: true };
  return { text: excerpt, excerpted: true };
}

/** A document can feed the AI only if we stored either its text or its PDF bytes. */
export function isDocumentReadable(doc: StudyDocument): boolean {
  if (doc.content?.trim()) return true;
  if (isPdfDocument(doc)) return Boolean(doc.fileUrl);
  return false;
}

/** Cheap summary used by the composer label — no string copying. */
export function getSubjectDocumentStatus(documents: StudyDocument[]): {
  total: number;
  readable: number;
  unreadable: number;
  unreadableNames: string[];
  unreadableDetails: Array<{ name: string; reason: string }>;
} {
  let readable = 0;
  const unreadableNames: string[] = [];
  const unreadableDetails: Array<{ name: string; reason: string }> = [];

  for (const doc of documents) {
    if (isDocumentReadable(doc)) {
      readable += 1;
      continue;
    }
    unreadableNames.push(doc.filename);
    unreadableDetails.push({
      name: doc.filename,
      reason: doc.error || DEFAULT_UNREADABLE_REASON,
    });
  }

  return {
    total: documents.length,
    readable,
    unreadable: unreadableNames.length,
    unreadableNames,
    unreadableDetails,
  };
}

/**
 * Build the exact payload the tutor route expects.
 * Text files are prioritised (cheap and precise); PDFs use the remaining budget.
 * When `question` is supplied, large files are reduced to the passages most
 * relevant to it, which keeps the prompt inside the provider's token budget.
 */
export function buildSubjectContext(
  subject: Pick<Subject, "id" | "title">,
  documents: StudyDocument[],
  question?: string
): SubjectContextResult {
  const files: SubjectContextFile[] = [];
  const includedFiles: string[] = [];
  const skipped: SkippedSubjectFile[] = [];

  let textChars = 0;
  let pdfCount = 0;
  let dataUrlChars = 0;

  const pushed = () => files.length >= SUBJECT_CONTEXT_LIMITS.maxFiles;
  const skip = (name: string, reason: string) => skipped.push({ name, reason });

  // Pass 1 — files with real text content.
  for (const doc of documents) {
    const text = doc.content?.trim();
    if (!text) continue;

    if (pushed()) {
      skip(doc.filename, `Only the first ${SUBJECT_CONTEXT_LIMITS.maxFiles} files are sent at a time.`);
      continue;
    }

    const remaining = SUBJECT_CONTEXT_LIMITS.promptCombinedChars - textChars;
    if (remaining <= 0) {
      skip(doc.filename, "The subject context size limit was reached.");
      continue;
    }

    const { text: excerpt } = selectRelevantExcerpt(
      text,
      question,
      Math.min(SUBJECT_CONTEXT_LIMITS.promptCharsPerFile, remaining)
    );
    textChars += excerpt.length;
    files.push({
      name: doc.filename,
      mimeType: doc.mimeType || "text/plain",
      content: excerpt,
    });
    includedFiles.push(doc.filename);
  }

  // Pass 2 — PDFs, sent as native document parts.
  for (const doc of documents) {
    if (doc.content?.trim()) continue; // already included as text
    if (!isPdfDocument(doc)) continue;

    if (!doc.fileUrl) {
      skip(doc.filename, "The PDF was saved without its contents. Delete and upload it again.");
      continue;
    }

    if (pushed()) {
      skip(doc.filename, `Only the first ${SUBJECT_CONTEXT_LIMITS.maxFiles} files are sent at a time.`);
      continue;
    }

    if (pdfCount >= SUBJECT_CONTEXT_LIMITS.maxPdfFiles) {
      skip(
        doc.filename,
        `Only ${SUBJECT_CONTEXT_LIMITS.maxPdfFiles} PDFs are analysed per message. Ask about this one directly, or attach it in the chat.`
      );
      continue;
    }

    if (dataUrlChars + doc.fileUrl.length > SUBJECT_CONTEXT_LIMITS.maxCombinedDataUrlChars) {
      skip(doc.filename, "The PDF is too large to send with this message.");
      continue;
    }

    dataUrlChars += doc.fileUrl.length;
    pdfCount += 1;
    files.push({ name: doc.filename, mimeType: "application/pdf", fileUrl: doc.fileUrl });
    includedFiles.push(doc.filename);
  }

  // Pass 3 — explain every remaining document that produced nothing.
  for (const doc of documents) {
    if (includedFiles.includes(doc.filename)) continue;
    if (skipped.some((entry) => entry.name === doc.filename)) continue;
    skip(doc.filename, doc.error || DEFAULT_UNREADABLE_REASON);
  }

  return {
    payload: {
      subjectId: subject.id,
      subjectTitle: subject.title,
      files,
    },
    includedFiles,
    skipped,
    textChars,
    pdfCount,
  };
}
