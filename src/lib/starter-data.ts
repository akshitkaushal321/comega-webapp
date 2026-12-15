import {
  Subject,
  StudyDocument,
  StudyOutput,
  Assessment,
  QuizQuestion,
  AssessmentAttempt,
  TopicSignal,
  RecentActivityItem,
  NextActionRecommendation,
  DashboardSummary,
  Assignment,
  AssignmentStatus,
} from "@/types";
import { computeLearningInsights } from "@/lib/cpie/learning-insights";
import type { ComegaEvent } from "@/types/backend";
import { buildProgress, type DashboardSourceData } from "@/lib/services/dashboard-aggregation";

/* ─── Storage Keys ───────────────────────────────────────────────────────── */
export const STORAGE_KEYS = {
  SUBJECTS: "comega_subjects",
  DOCUMENTS: "comega_documents",
  ASSIGNMENTS: "comega_assignments",
  OUTPUTS: "comega_study_outputs",
  ASSESSMENTS: "comega_assessments",
  QUIZ_ATTEMPTS: "comega_quiz_attempts",
  ACTIVITIES: "comega_recent_activities",
  INITIALIZED_PREFIX: "comega_starter_initialized_",
} as const;

/* ─── Neutral Fallback (only used when no subjects exist yet) ─────────────── */
export const DEFAULT_GENERAL_SUBJECT: Subject = {
  id: "general",
  userId: "usr-active",
  title: "General Study",
  description: "General academic topics",
  color: "#579BFF",
  documentCount: 0,
  createdAt: new Date().toISOString(),
};

// Backwards-compatibility alias for legacy imports without hardcoded OS data
export const STARTER_SUBJECT: Subject = DEFAULT_GENERAL_SUBJECT;

export function getInitKey(userId?: string | null): string {
  const cleanId = userId?.trim() || "guest";
  return `${STORAGE_KEYS.INITIALIZED_PREFIX}${cleanId}`;
}

export function isStarterInitialized(userId?: string | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(getInitKey(userId)) === "true";
  } catch {
    return false;
  }
}

const PURGE_VERSION = "v3"; // bump this to force a fresh wipe on next load
const PURGE_VERSION_KEY = "comega_purge_version";

/**
 * One-time full purge: clears ALL comega data from localStorage when the purge
 * version changes (e.g. after removing mock subjects). After the first run the
 * version flag is written so subsequent page loads are instant no-ops.
 */
export function purgeLegacyStarterData(): void {
  if (typeof window === "undefined") return;
  try {
    const done = localStorage.getItem(PURGE_VERSION_KEY);
    if (done === PURGE_VERSION) return; // already wiped this version

    // Wipe every comega key completely so stale mock/demo subjects are gone
    const keysToClear = [
      STORAGE_KEYS.SUBJECTS,
      STORAGE_KEYS.DOCUMENTS,
      STORAGE_KEYS.ASSIGNMENTS,
      STORAGE_KEYS.OUTPUTS,
      STORAGE_KEYS.ASSESSMENTS,
      STORAGE_KEYS.QUIZ_ATTEMPTS,
      STORAGE_KEYS.ACTIVITIES,
    ];
    for (const key of keysToClear) {
      localStorage.removeItem(key);
    }
    // Also clear any per-assessment question keys
    const allKeys = Object.keys(localStorage);
    for (const k of allKeys) {
      if (k.startsWith("comega_quiz_questions_") || k.startsWith(STORAGE_KEYS.INITIALIZED_PREFIX)) {
        localStorage.removeItem(k);
      }
    }

    localStorage.setItem(PURGE_VERSION_KEY, PURGE_VERSION);
  } catch {}
}

/**
 * No-op starter initialization — never inserts dummy/sample data.
 */
export function initStarterData(userId?: string | null): boolean {
  if (typeof window === "undefined") return false;
  purgeLegacyStarterData();
  const initKey = getInitKey(userId);
  try {
    localStorage.setItem(initKey, "true");
  } catch {}
  return true;
}

/* ─── Subjects Store ─────────────────────────────────────────────────────── */

export function getStoredSubjects(): Subject[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SUBJECTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s: Subject) => s.id !== "sub-2" && s.id !== "test-subject-os") : [];
  } catch (e) {
    console.error("Failed to load subjects:", e);
    return [];
  }
}

export function getSubjectById(id: string): Subject | undefined {
  const subjects = getStoredSubjects();
  return subjects.find((s) => s.id === id);
}

/* ─── Document storage quota guard ─────────────────────────────────────────
 * localStorage is capped (~5 MB) and a single PDF data URL can exceed that
 * alone — that was the QuotaExceededError on subject creation. Rules:
 * - PDF/image bytes (data: URLs) are NEVER persisted to localStorage. They
 *   live in memory for this session (guests) or in Supabase Storage
 *   (signed-in, mirrored by subject-store) and are re-attached from memory
 *   while the session lasts.
 * - If the quota still blows up (many large text files), cached extracted
 *   content is shed oldest-first and the write retried — the save never
 *   throws to the UI. Signed-in content re-syncs from the server.
 */
const inMemoryFileUrls = new Map<string, string>();

function sanitizeDocsForStorage(docs: StudyDocument[]): StudyDocument[] {
  return docs.map((doc) => {
    if (typeof doc.fileUrl === "string" && doc.fileUrl.startsWith("data:")) {
      inMemoryFileUrls.set(doc.id, doc.fileUrl);
      return { ...doc, fileUrl: undefined };
    }
    return doc;
  });
}

function attachInMemoryFileUrls(docs: StudyDocument[]): StudyDocument[] {
  return docs.map((doc) =>
    !doc.fileUrl && inMemoryFileUrls.has(doc.id)
      ? { ...doc, fileUrl: inMemoryFileUrls.get(doc.id) }
      : doc
  );
}

function persistDocuments(docs: StudyDocument[]): StudyDocument[] {
  const sanitized = sanitizeDocsForStorage(docs);
  try {
    localStorage.setItem(STORAGE_KEYS.DOCUMENTS, JSON.stringify(sanitized));
    return attachInMemoryFileUrls(sanitized);
  } catch {
    // Quota: shed cached extracted content (oldest first), keep metadata rows.
    const byAge = [...sanitized].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    let candidate = byAge.map((doc) => ({ ...doc, content: undefined }));
    try {
      localStorage.setItem(STORAGE_KEYS.DOCUMENTS, JSON.stringify(candidate));
      return attachInMemoryFileUrls(candidate);
    } catch {
      // Last resort: keep only metadata for the newest 200 documents.
      candidate = candidate.slice(0, 200);
      try {
        localStorage.setItem(STORAGE_KEYS.DOCUMENTS, JSON.stringify(candidate));
      } catch (e) {
        console.warn("Could not persist documents (storage full):", e);
      }
      return attachInMemoryFileUrls(candidate);
    }
  }
}

export function saveNewSubject(subject: Subject, initialDocs: StudyDocument[] = []): Subject[] {
  if (typeof window === "undefined") return [subject];
  try {
    const currentSubjects = getStoredSubjects();
    const updatedSubjects = [subject, ...currentSubjects];
    localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(updatedSubjects));

    if (initialDocs.length > 0) {
      const currentDocs = getStoredDocuments();
      persistDocuments([...initialDocs, ...currentDocs]);
    }

    window.dispatchEvent(new CustomEvent("comega_subjects_updated"));
    return updatedSubjects;
  } catch (e) {
    console.error("Failed to save subject:", e);
    return [subject];
  }
}

export function deleteSubject(subjectId: string): Subject[] {
  if (typeof window === "undefined") return [];
  try {
    const currentSubjects = getStoredSubjects();
    const updated = currentSubjects.filter((s) => s.id !== subjectId);
    localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(updated));

    // Also delete associated documents
    const currentDocs = getStoredDocuments();
    const remainingDocs = currentDocs.filter((d) => d.subjectId !== subjectId);
    for (const doc of currentDocs) {
      if (doc.subjectId === subjectId) inMemoryFileUrls.delete(doc.id);
    }
    persistDocuments(remainingDocs);

    // Also delete associated assignments and outputs
    const currentAssigns = getStoredAssignments();
    const remainingAssigns = currentAssigns.filter((a) => a.subjectId !== subjectId);
    localStorage.setItem(STORAGE_KEYS.ASSIGNMENTS, JSON.stringify(remainingAssigns));

    const currentOutputs = getStoredOutputs();
    const remainingOutputs = currentOutputs.filter((o) => o.subjectId !== subjectId);
    localStorage.setItem(STORAGE_KEYS.OUTPUTS, JSON.stringify(remainingOutputs));

    window.dispatchEvent(new CustomEvent("comega_subjects_updated"));
    return updated;
  } catch (e) {
    console.error("Failed to delete subject:", e);
    return [];
  }
}

/* ─── Documents Store ────────────────────────────────────────────────────── */

export function getStoredDocuments(subjectId?: string): StudyDocument[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DOCUMENTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const docs: StudyDocument[] = Array.isArray(parsed)
      ? parsed.filter((d: StudyDocument) => d.id !== "doc-1" && d.id !== "test-file-os")
      : [];
    const attached = attachInMemoryFileUrls(docs);
    return subjectId ? attached.filter((d) => d.subjectId === subjectId) : attached;
  } catch (e) {
    console.error("Failed to load documents:", e);
    return [];
  }
}

export function addDocumentToSubject(doc: StudyDocument): StudyDocument[] {
  if (typeof window === "undefined") return [doc];
  try {
    const currentDocs = getStoredDocuments();
    const updatedDocs = persistDocuments([doc, ...currentDocs.filter((d) => d.id !== doc.id)]);

    // Increment documentCount on subject
    const currentSubjects = getStoredSubjects();
    const updatedSubjects = currentSubjects.map((s) => {
      if (s.id === doc.subjectId) {
        return {
          ...s,
          documentCount: (s.documentCount || 0) + 1,
        };
      }
      return s;
    });
    localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(updatedSubjects));

    // Record activity
    recordActivity({
      type: "document_upload",
      title: `Uploaded '${doc.filename}'`,
      subjectTitle: currentSubjects.find((s) => s.id === doc.subjectId)?.title || "Study Material",
      subjectId: doc.subjectId,
      timestamp: "Just now",
      href: `/library/${doc.subjectId}`,
    });

    window.dispatchEvent(new CustomEvent("comega_documents_updated"));
    return updatedDocs;
  } catch (e) {
    console.error("Failed to add document:", e);
    return [doc];
  }
}

export function deleteDocumentFromStore(docId: string): StudyDocument[] {
  if (typeof window === "undefined") return [];
  try {
    const currentDocs = getStoredDocuments();
    const targetDoc = currentDocs.find((d) => d.id === docId);
    inMemoryFileUrls.delete(docId);
    const updatedDocs = persistDocuments(currentDocs.filter((d) => d.id !== docId));

    if (targetDoc) {
      // Decrement documentCount on subject
      const currentSubjects = getStoredSubjects();
      const updatedSubjects = currentSubjects.map((s) => {
        if (s.id === targetDoc.subjectId) {
          return {
            ...s,
            documentCount: Math.max(0, (s.documentCount || 1) - 1),
          };
        }
        return s;
      });
      localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(updatedSubjects));
    }

    window.dispatchEvent(new CustomEvent("comega_documents_updated"));
    return updatedDocs;
  } catch (e) {
    console.error("Failed to delete document:", e);
    return [];
  }
}

/* ─── Assignments Store ──────────────────────────────────────────────────── */

export function getStoredAssignments(): Assignment[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ASSIGNMENTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((a: Assignment) => a.id !== "assign-1" && a.id !== "test-assignment-os")
      : [];
  } catch {
    return [];
  }
}

export function saveStoredAssignment(assignment: Assignment): Assignment[] {
  if (typeof window === "undefined") return [assignment];
  try {
    const list = getStoredAssignments().filter((a) => a.id !== assignment.id);
    list.unshift(assignment);
    localStorage.setItem(STORAGE_KEYS.ASSIGNMENTS, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent("comega_assignments_updated"));
    return list;
  } catch {
    return [assignment];
  }
}

export function updateAssignmentStatus(id: string, status: AssignmentStatus): Assignment[] {
  if (typeof window === "undefined") return [];
  try {
    const list = getStoredAssignments().map((a) =>
      a.id === id ? { ...a, status } : a
    );
    localStorage.setItem(STORAGE_KEYS.ASSIGNMENTS, JSON.stringify(list));

    if (status === "completed") {
      const target = list.find((a) => a.id === id);
      if (target) {
        recordActivity({
          type: "quiz_attempt",
          title: `Completed assignment '${target.title}'`,
          subjectTitle: target.subjectTitle,
          subjectId: target.subjectId,
          timestamp: "Just now",
          href: target.subjectId ? `/library/${target.subjectId}` : "/library",
        });
      }
    }

    window.dispatchEvent(new CustomEvent("comega_assignments_updated"));
    return list;
  } catch {
    return [];
  }
}

export function deleteStoredAssignment(id: string): Assignment[] {
  if (typeof window === "undefined") return [];
  try {
    const list = getStoredAssignments().filter((a) => a.id !== id);
    localStorage.setItem(STORAGE_KEYS.ASSIGNMENTS, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent("comega_assignments_updated"));
    return list;
  } catch {
    return [];
  }
}

/* ─── Study Outputs (AI Notes) Store ─────────────────────────────────────── */

export function getStoredOutputs(subjectId?: string): StudyOutput[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.OUTPUTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list: StudyOutput[] = Array.isArray(parsed)
      ? parsed.filter((o: StudyOutput) => o.id !== "out-1")
      : [];
    return subjectId ? list.filter((o) => o.subjectId === subjectId) : list;
  } catch {
    return [];
  }
}

export function saveStoredOutput(output: StudyOutput): StudyOutput[] {
  if (typeof window === "undefined") return [output];
  try {
    const list = getStoredOutputs().filter((o) => o.id !== output.id);
    list.unshift(output);
    localStorage.setItem(STORAGE_KEYS.OUTPUTS, JSON.stringify(list));

    recordActivity({
      type: "output_saved",
      title: `Saved '${output.title}'`,
      subjectTitle: getSubjectById(output.subjectId)?.title || "Study Note",
      subjectId: output.subjectId,
      timestamp: "Just now",
      href: "/library",
    });

    window.dispatchEvent(new CustomEvent("comega_outputs_updated"));
    return list;
  } catch {
    return [output];
  }
}

export function deleteStoredOutput(id: string): StudyOutput[] {
  if (typeof window === "undefined") return [];
  try {
    const list = getStoredOutputs().filter((o) => o.id !== id);
    localStorage.setItem(STORAGE_KEYS.OUTPUTS, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent("comega_outputs_updated"));
    return list;
  } catch {
    return [];
  }
}

/* ─── Assessments & Quizzes Store ────────────────────────────────────────── */

export function getStoredAssessments(subjectId?: string): Assessment[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ASSESSMENTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list: Assessment[] = Array.isArray(parsed)
      ? parsed.filter((a: Assessment) => a.id !== "quiz-1")
      : [];
    return subjectId ? list.filter((a) => a.subjectId === subjectId) : list;
  } catch {
    return [];
  }
}

export function getAssessmentById(id: string): Assessment | undefined {
  const list = getStoredAssessments();
  return list.find((a) => a.id === id);
}

export function getStoredQuizQuestions(assessmentId?: string): QuizQuestion[] {
  if (typeof window === "undefined") return [];
  try {
    const key = assessmentId ? `comega_quiz_questions_${assessmentId}` : "comega_quiz_questions";
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getStoredQuizAttempts(): AssessmentAttempt[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.QUIZ_ATTEMPTS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function recordQuizAttempt(
  attempt: Omit<AssessmentAttempt, "id" | "completedAt"> & {
    id?: string;
    completedAt?: string;
  }
): AssessmentAttempt[] {
  const fullAttempt: AssessmentAttempt = {
    id: attempt.id || `att-${Date.now()}`,
    completedAt: attempt.completedAt || new Date().toISOString(),
    ...attempt,
  };
  if (typeof window === "undefined") return [fullAttempt];
  try {
    const list = getStoredQuizAttempts();
    list.unshift(fullAttempt);
    localStorage.setItem(STORAGE_KEYS.QUIZ_ATTEMPTS, JSON.stringify(list));

    const assessment = getAssessmentById(fullAttempt.assessmentId);
    recordActivity({
      type: "quiz_attempt",
      title: `Completed '${assessment?.title || "Practice Quiz"}'`,
      subjectTitle: assessment ? getSubjectById(assessment.subjectId)?.title || "Assessment" : "Assessment",
      subjectId: assessment?.subjectId || "",
      timestamp: "Just now",
      score: fullAttempt.score,
      href: `/assessment/${fullAttempt.assessmentId}`,
    });

    window.dispatchEvent(new CustomEvent("comega_attempts_updated"));
    return list;
  } catch {
    return [fullAttempt];
  }
}

/**
 * Merge attempts fetched from Supabase (another device) into the local store.
 * Existing local attempts win (they carry per-question responses the remote
 * rows don't), missing ones are prepended, and no activity is recorded —
 * this is a sync, not a new completion.
 */
export function mergeRemoteQuizAttempts(remoteAttempts: AssessmentAttempt[]): AssessmentAttempt[] {
  if (typeof window === "undefined" || remoteAttempts.length === 0) return getStoredQuizAttempts();
  try {
    const local = getStoredQuizAttempts();
    const known = new Set(local.map((attempt) => attempt.id));
    const missing = remoteAttempts.filter((attempt) => attempt?.id && !known.has(attempt.id));
    if (missing.length === 0) return local;
    const merged = [...missing, ...local].sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    localStorage.setItem(STORAGE_KEYS.QUIZ_ATTEMPTS, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent("comega_attempts_updated"));
    return merged;
  } catch {
    return getStoredQuizAttempts();
  }
}

/* ─── Activities Store ───────────────────────────────────────────────────── */

export function getStoredActivities(): RecentActivityItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ACTIVITIES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((a: RecentActivityItem) => a.id !== "act-1" && a.id !== "act-2")
      : [];
  } catch {
    return [];
  }
}

export function recordActivity(item: Omit<RecentActivityItem, "id">): void {
  if (typeof window === "undefined") return;
  try {
    const newItem: RecentActivityItem = {
      ...item,
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    const list = getStoredActivities();
    list.unshift(newItem);
    const trimmed = list.slice(0, 15);
    localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent("comega_activities_updated"));
  } catch {}
}

/* ─── Real Dashboard Summary Computation ─────────────────────────────────── */

export function getDashboardSummary(): DashboardSummary {
  const documents = getStoredDocuments();
  const assignments = getStoredAssignments();
  const attempts = getStoredQuizAttempts();
  const activities = getStoredActivities();

  let averageQuizScore = 0;
  if (attempts.length > 0) {
    const totalScore = attempts.reduce((acc, cur) => acc + cur.score, 0);
    averageQuizScore = Math.round(totalScore / attempts.length);
  }

  const totalStudyHoursThisWeek = attempts.length > 0 ? parseFloat((attempts.length * 0.4).toFixed(1)) : 0;

  const subjects = getStoredSubjects();
  const learningInsights = computeLearningInsights({
    attempts,
    questionsMap: (assessmentId: string) => getStoredQuizQuestions(assessmentId),
    subjects: subjects.map((s) => ({ id: s.id, title: s.title })),
  });

  // Local/guest mode has no API aggregation, but the progress chart still needs
  // real buckets. Derive them from stored attempts and activities using the
  // same bucketing the remote dashboard uses.
  const localEvents: ComegaEvent[] = [
    ...attempts.map((attempt) => ({
      id: `local-attempt-${attempt.id}`,
      userId: "usr-active",
      section: "skill_assessment" as const,
      type: "assessment_completed" as const,
      subjectId: attempt.subjectId || null,
      occurredAt: attempt.completedAt,
      idempotencyKey: `local-attempt-${attempt.id}`,
      metadata: {
        score: attempt.total > 0 ? Math.round((attempt.score / attempt.total) * 100) : Math.round(attempt.score),
        title: attempt.subjectTitle || "Assessment",
      },
    })),
    // Quiz activities duplicate attempts, which already carry the verified score.
    ...activities.filter((activity) => activity.type !== "quiz_attempt").map((activity) => ({
      id: `local-activity-${activity.id}`,
      userId: "usr-active",
      section: activity.type === "tutor_session" ? "ai_tutor" as const : "subject_library" as const,
      type: activity.type === "tutor_session" ? "topic_studied" as const : activity.type === "document_upload" ? "file_uploaded" as const : "note_saved" as const,
      subjectId: activity.subjectId || null,
      occurredAt: activity.timestamp,
      idempotencyKey: `local-activity-${activity.id}`,
      metadata: { title: activity.title },
    })),
  ];
  const localSource: DashboardSourceData = {
    userId: "usr-active",
    events: localEvents,
    // Local mode has no stopwatch; mirror the 0.4h-per-attempt estimate already
    // used for the headline study-time card.
    sessions: attempts.map((attempt) => ({
      subjectId: attempt.subjectId || null,
      startedAt: attempt.completedAt,
      activeSeconds: 0.4 * 3600,
      status: "completed",
    })),
    subjects: subjects.map((subject) => ({ id: subject.id, title: subject.title, color: subject.color })),
    documentCount: documents.length,
    assignments,
    attempts,
  };
  const now = new Date();
  const localProgressDataset = {
    daily: buildProgress("daily", localSource, now),
    weekly: buildProgress("weekly", localSource, now),
    monthly: buildProgress("monthly", localSource, now),
    yearly: buildProgress("yearly", localSource, now),
  };

  const topicSignals: TopicSignal[] = learningInsights.weaknesses.map((w) => ({
    topic: w.topic,
    subjectId: w.subjectId,
    subjectTitle: w.subjectTitle,
    accuracyRate: w.accuracyRate,
    status: w.accuracyRate < 40 ? ("critical" as const) : ("needs_review" as const),
    lastTestedAt: w.lastTestedAt,
  }));

  const nextActions: NextActionRecommendation[] = [];

  const pendingAssignment = assignments.find((a) => a.status === "pending" || a.status === "in_progress");
  if (pendingAssignment) {
    nextActions.push({
      id: `rec-${pendingAssignment.id}`,
      title: pendingAssignment.title,
      description: `${pendingAssignment.description || ""} (${pendingAssignment.dueDate || "Pending"})`,
      actionLabel: "Open Subject",
      href: pendingAssignment.subjectId ? `/library/${pendingAssignment.subjectId}` : "/library",
      category: "review_topic",
      subjectTitle: pendingAssignment.subjectTitle,
    });
  }

  return {
    userId: "usr-active",
    totalStudyHoursThisWeek,
    averageQuizScore,
    documentsIndexed: documents.length,
    topicSignals,
    recentActivities: activities,
    nextActions,
    assignments,
    learningInsights,
    progressDataset: localProgressDataset,
  };
}
