/**
 * Deterministic syllabus parser.
 *
 * Turns raw syllabus text (extracted from a CUIMS PDF/DOCX or pasted by the
 * student) into structured subjects with units, topics and subtopics.
 *
 * This module is pure and dependency-free so it can run on both the server
 * route (fallback when no AI provider is configured) and the client (fallback
 * when the parse API is unreachable). The AI path in
 * `app/api/syllabus/import/parse/route.ts` is preferred for messy documents,
 * but this parser guarantees the feature always works.
 */

import type {
  ImportedSubjectDraft,
  ParsedSubject,
  SyllabusSubtopic,
  SyllabusTopic,
  SyllabusUnit,
} from "@/types";

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function createEmptySubtopic(title = ""): SyllabusSubtopic {
  return { id: nextId("sub"), title };
}

export function createEmptyTopic(title = ""): SyllabusTopic {
  return { id: nextId("top"), title, subtopics: [] };
}

export function createEmptyUnit(title = ""): SyllabusUnit {
  return { id: nextId("unit"), title, topics: [] };
}

/* ─── Line patterns ──────────────────────────────────────────────────────── */

const SUBJECT_TITLE = /^\s*(?:subject|course|paper)\s*(?:title|name)?\s*[:\-–—]\s*(.+?)\s*$/i;
const SUBJECT_CODE =
  /^\s*(?:subject|course|paper)?\s*(?:code|no\.?|number)\s*[:\-–—]\s*([A-Za-z0-9][A-Za-z0-9 \-./&]{0,23})\s*$/i;
const SEMESTER = /^\s*(?:semester|sem)\s*[:\-–—]?\s*([IVXLCivxlc0-9]{1,4})\b\s*$/i;
const UNIT_LINE =
  /^\s*(?:unit|module|chapter|section|part)\s*[-–—:.]?\s*([IVXLCDMivxlcdm0-9]{1,5})\s*[:.\-–—)]?\s*(.*?)\s*$/i;
const NUMBERED_LINE = /^\s*(\d+(?:\.\d+){0,3})[.)]?\s+(.+?)\s*$/;
const BULLET_LINE = /^\s*(?:[-•*·▪‣]|\u2022)\s+(.+?)\s*$/;
const ROMAN = /^[ivxlcdm]+$/i;

interface WorkingSubject {
  title: string;
  code?: string;
  semester?: string;
  description: string[];
  units: SyllabusUnit[];
}

function newWorkingSubject(title: string): WorkingSubject {
  return { title, description: [], units: [] };
}

function isLikelyAllCapsTitle(line: string): boolean {
  const letters = line.replace(/[^A-Za-z]/g, "");
  if (letters.length < 3) return false;
  return letters === letters.toUpperCase() && !/[.:;]$/.test(line.trim());
}

/**
 * Parses syllabus text into subjects.
 * `fallbackTitle` is used when the document has content but no subject header
 * (e.g. a single-subject syllabus downloaded from CUIMS).
 */
export function parseSyllabus(text: string, fallbackTitle = "Imported Subject"): ParsedSubject[] {
  const lines = (text || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/g, ""));

  const subjects: WorkingSubject[] = [];
  let current: WorkingSubject | null = null;
  let currentUnit: SyllabusUnit | null = null;
  let currentTopic: SyllabusTopic | null = null;
  let pendingCode: string | undefined;
  let pendingSemester: string | undefined;

  const ensureSubject = (title: string): WorkingSubject => {
    const subject = newWorkingSubject(title);
    subject.code = pendingCode;
    subject.semester = pendingSemester;
    pendingCode = undefined;
    pendingSemester = undefined;
    subjects.push(subject);
    currentUnit = null;
    currentTopic = null;
    return subject;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const codeMatch = SUBJECT_CODE.exec(line);
    if (codeMatch && !UNIT_LINE.test(line)) {
      const code = codeMatch[1].trim();
      if (current) current.code = current.code ?? code;
      else pendingCode = pendingCode ?? code;
      continue;
    }

    const semesterMatch = SEMESTER.exec(line);
    if (semesterMatch) {
      const semester = semesterMatch[1].trim();
      if (current) current.semester = current.semester ?? semester;
      else pendingSemester = pendingSemester ?? semester;
      continue;
    }

    const titleMatch = SUBJECT_TITLE.exec(line);
    if (titleMatch) {
      current = ensureSubject(titleMatch[1].trim());
      continue;
    }

    const unitMatch = UNIT_LINE.exec(line);
    if (unitMatch && !NUMBERED_LINE.test(line)) {
      if (!current) current = ensureSubject(fallbackTitle);
      const label = unitMatch[1].trim();
      const rest = (unitMatch[2] || "").trim();
      const display = ROMAN.test(label) || /^\d+$/.test(label) ? `Unit ${label.toUpperCase()}` : label;
      currentUnit = createEmptyUnit(rest ? (rest.length > 4 ? rest : `${display}: ${rest}`) : display);
      current.units.push(currentUnit);
      currentTopic = null;
      continue;
    }

    const numberedMatch = NUMBERED_LINE.exec(line);
    if (numberedMatch) {
      if (!current) current = ensureSubject(fallbackTitle);
      if (!currentUnit) {
        currentUnit = createEmptyUnit("General");
        current.units.push(currentUnit);
      }
      const depth = numberedMatch[1].split(".").length;
      const body = numberedMatch[2].trim();
      if (depth <= 2) {
        currentTopic = createEmptyTopic(body);
        currentUnit.topics.push(currentTopic);
      } else if (currentTopic) {
        currentTopic.subtopics.push(createEmptySubtopic(body));
      } else {
        currentTopic = createEmptyTopic(body);
        currentUnit.topics.push(currentTopic);
      }
      continue;
    }

    const bulletMatch = BULLET_LINE.exec(line);
    if (bulletMatch) {
      if (!current) current = ensureSubject(fallbackTitle);
      if (!currentUnit) {
        currentUnit = createEmptyUnit("General");
        current.units.push(currentUnit);
      }
      currentTopic = createEmptyTopic(bulletMatch[1].trim());
      currentUnit.topics.push(currentTopic);
      continue;
    }

    // A standalone all-caps line with no unit prefix usually starts a new
    // subject in syllabus exports that omit "Subject:" labels.
    if (isLikelyAllCapsTitle(line) && line.length <= 80 && !currentUnit) {
      current = ensureSubject(toTitleCase(line));
      continue;
    }

    if (current) {
      if (currentTopic && !currentTopic.title) currentTopic.title = line;
      else if (current.description.length < 4) current.description.push(line);
    }
  }

  const result = finalize(subjects, fallbackTitle);
  if (result.length === 0 && lines.some((line) => line.trim().length > 0)) {
    // Plain prose with no headers/units: keep it as one subject so the
    // student can still review and rename it instead of losing the upload.
    const description = lines
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 4)
      .join(" ")
      .slice(0, 240);
    result.push({ title: fallbackTitle, description, units: [] });
  }
  return result;
}

function toTitleCase(value: string): string {
  return value
    .toLowerCase()
    .split(/\s+/)
    .map((word) => (word.length > 2 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function finalize(subjects: WorkingSubject[], fallbackTitle: string): ParsedSubject[] {
  const working = subjects.filter((subject) => subject.title.trim().length > 0);

  return working.map((subject) => {
    const units = subject.units
      .map((unit) => ({
        ...unit,
        title: unit.title.trim() || "Unit",
        topics: unit.topics
          .map((topic) => ({
            ...topic,
            title: topic.title.trim() || "Topic",
            subtopics: topic.subtopics.filter((sub) => sub.title.trim().length > 0),
          }))
          .filter((topic) => topic.title.length > 0 || topic.subtopics.length > 0),
      }))
      .filter((unit) => unit.title.length > 0 || unit.topics.length > 0);

    const description =
      subject.description.join(" ").slice(0, 240).trim() ||
      (units.length
        ? `${units.length} unit${units.length === 1 ? "" : "s"} from the imported syllabus.`
        : `Imported from ${fallbackTitle}.`);

    return {
      title: subject.title.trim() || fallbackTitle,
      code: subject.code?.trim() || undefined,
      semester: subject.semester?.trim() || undefined,
      description,
      units,
    };
  });
}

/* ─── Outline text (for display + RAG indexing) ──────────────────────────── */

export function syllabusOutlineText(subject: ParsedSubject): string {
  const parts: string[] = [`${subject.title}${subject.code ? ` (${subject.code})` : ""}`];
  if (subject.semester) parts.push(`Semester: ${subject.semester}`);
  for (const unit of subject.units) {
    parts.push(`\n${unit.title}`);
    for (const topic of unit.topics) {
      parts.push(`- ${topic.title}`);
      for (const sub of topic.subtopics) parts.push(`  - ${sub.title}`);
    }
  }
  return parts.join("\n");
}

/* ─── Duplicate detection ────────────────────────────────────────────────── */

export function normalizeSubjectKey(value?: string): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Codes compare with all separators removed so "CS 301" === "CS301". */
export function normalizeCode(value?: string): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function subjectMatchKey(subject: { code?: string; title: string }): string {
  const code = normalizeCode(subject.code);
  return code || normalizeSubjectKey(subject.title);
}

/**
 * Finds an existing subject that matches a parsed one. Code wins when both
 * sides have one; otherwise titles are compared on a normalized key.
 */
export function findExistingSubject(
  parsed: { code?: string; title: string },
  existing: Array<{ id: string; code?: string; title: string }>
): { id: string } | undefined {
  const parsedCode = normalizeCode(parsed.code);
  if (parsedCode) {
    const byCode = existing.find(
      (subject) => subject.code && normalizeCode(subject.code) === parsedCode
    );
    if (byCode) return { id: byCode.id };
  }
  const parsedTitle = normalizeSubjectKey(parsed.title);
  if (!parsedTitle) return undefined;
  const byTitle = existing.find((subject) => normalizeSubjectKey(subject.title) === parsedTitle);
  return byTitle ? { id: byTitle.id } : undefined;
}

/** Builds the editable preview drafts from parsed subjects. */
export function buildImportDrafts(
  parsed: ParsedSubject[],
  existing: Array<{ id: string; code?: string; title: string }>,
  sourceText?: string
): ImportedSubjectDraft[] {
  return parsed.map((subject, index) => {
    const match = findExistingSubject(subject, existing);
    return {
      ...subject,
      id: nextId(`draft${index}`),
      sourceText,
      selected: true,
      existingSubjectId: match?.id,
      action: match ? "update" : "create",
    };
  });
}
