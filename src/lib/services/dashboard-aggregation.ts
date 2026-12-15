import type {
  Assignment,
  DashboardSummary,
  ProgressDataPoint,
  ProgressTimeframe,
  SubjectProgressSummary,
} from "@/types/dashboard";
import type { CpieDecision, ComegaEvent } from "@/types/backend";
import { computeLearningInsights } from "@/lib/cpie/learning-insights";
import { isCasualStoredTopic } from "@/lib/cpie/intent-classifier";
import type { AssessmentAttempt } from "@/types/assessment";

export interface DashboardSourceData {
  userId: string;
  events: ComegaEvent[];
  sessions: Array<{ subjectId: string | null; startedAt: string; lastActiveAt?: string; activeSeconds: number; status: string }>;
  subjects: Array<{ id: string; title: string; color?: string }>;
  documentCount: number;
  /** Real per-subject document counts (from study_documents), when available. */
  documentsBySubject?: Record<string, number>;
  assignments?: Assignment[];
  attempts?: AssessmentAttempt[];
  decisions?: CpieDecision[];
  isTemporary?: boolean;
  sessionId?: string;
}

type Bucket = { label: string; start: Date; end: Date; studySeconds: number; activities: number; scores: number[]; subjectScores: Record<string, number[]> };

function createBucket(label: string, start: Date, end: Date): Bucket {
  return { label, start, end, studySeconds: 0, activities: 0, scores: [], subjectScores: {} };
}

function startOfDay(date: Date): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

function createBuckets(timeframe: ProgressTimeframe, now: Date): Bucket[] {
  if (timeframe === "daily") {
    const start = startOfDay(now);
    return Array.from({ length: 6 }, (_, index) => {
      const bucketStart = new Date(start);
      bucketStart.setHours(index * 4);
      const end = new Date(bucketStart);
      end.setHours(end.getHours() + 4);
      return createBucket(bucketStart.toLocaleTimeString("en", { hour: "numeric" }), bucketStart, end);
    });
  }

  if (timeframe === "weekly") {
    const today = startOfDay(now);
    return Array.from({ length: 7 }, (_, index) => {
      const start = new Date(today);
      start.setDate(start.getDate() - (6 - index));
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      return createBucket(start.toLocaleDateString("en", { weekday: "short" }), start, end);
    });
  }

  if (timeframe === "monthly") {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const weeks = Math.ceil(daysInMonth / 7);
    return Array.from({ length: weeks }, (_, index) => {
      const start = new Date(monthStart);
      start.setDate(index * 7 + 1);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      return createBucket(`Week ${index + 1}`, start, end);
    });
  }

  return Array.from({ length: 12 }, (_, index) => {
    const start = new Date(now.getFullYear(), index, 1);
    const end = new Date(now.getFullYear(), index + 1, 1);
    return createBucket(start.toLocaleDateString("en", { month: "short" }), start, end);
  });
}

function getEventScore(event: ComegaEvent): number | undefined {
  const score = event.metadata?.score;
  return event.type === "assessment_completed" && typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 100 ? score : undefined;
}

/**
 * Study seconds belong to the day they were last active, not the day the
 * session happened to start — a resumed/long session must credit the day
 * the student actually studied.
 */
function sessionTime(session: { startedAt: string; lastActiveAt?: string }): number {
  const lastActive = session.lastActiveAt ? Date.parse(session.lastActiveAt) : NaN;
  return Number.isFinite(lastActive) ? lastActive : Date.parse(session.startedAt);
}

/**
 * The only event types that count as learning activity. Management events
 * (subject_created, file_uploaded, assessment_created/started) are library
 * operations, not completed learning, and casual `topic_studied` rows
 * (greetings/small talk captured before intent gating existed) are excluded
 * at read time so historical genuine data is preserved while garbage
 * disappears from the dashboard without deleting anything.
 */
const LEARNING_EVENT_TYPES = new Set(["topic_studied", "assessment_completed", "note_saved", "pdf_saved"]);

export function isLearningEvent(event: ComegaEvent): boolean {
  if (!LEARNING_EVENT_TYPES.has(event.type)) return false;
  if (event.type === "topic_studied") {
    const intent = typeof event.metadata?.intent === "string" ? event.metadata.intent : null;
    if (intent === "casual" || intent === "greeting") return false;
    const topic =
      (typeof event.metadata?.topic === "string" ? event.metadata.topic : null) ??
      (typeof event.metadata?.title === "string" ? event.metadata.title : null);
    if (isCasualStoredTopic(topic)) return false;
  }
  return true;
}

export function buildProgress(timeframe: ProgressTimeframe, source: DashboardSourceData, now: Date) {
  const buckets = createBuckets(timeframe, now);
  const rangeStart = buckets[0]?.start.getTime() ?? now.getTime();
  const rangeEnd = now.getTime();
  const events = source.events.filter((event) => {
    const time = Date.parse(event.occurredAt);
    return event.userId === source.userId && time >= rangeStart && time <= rangeEnd && isLearningEvent(event);
  });
  const sessions = source.sessions.filter((session) => {
    const time = sessionTime(session);
    return Number.isFinite(session.activeSeconds) && session.activeSeconds > 0 && time >= rangeStart && time <= rangeEnd;
  });

  for (const event of events) {
    const time = Date.parse(event.occurredAt);
    const bucket = buckets.find((item) => time >= item.start.getTime() && time < item.end.getTime());
    if (!bucket) continue;
    bucket.activities += 1;
    const score = getEventScore(event);
    if (score !== undefined) {
      bucket.scores.push(score);
      if (event.subjectId) (bucket.subjectScores[event.subjectId] ??= []).push(score);
    }
  }
  for (const session of sessions) {
    const time = sessionTime(session);
    const bucket = buckets.find((item) => time >= item.start.getTime() && time < item.end.getTime());
    if (bucket) bucket.studySeconds += session.activeSeconds;
  }

  const scores = events.map(getEventScore).filter((score): score is number => score !== undefined);
  const totalStudySeconds = sessions.reduce((sum, session) => sum + session.activeSeconds, 0);
  const data: ProgressDataPoint[] = buckets.map((bucket) => ({
    label: bucket.label,
    studyHours: bucket.studySeconds / 3600,
    activitiesCount: bucket.activities,
    ...(bucket.scores.length ? { quizScore: Math.round(bucket.scores.reduce((sum, score) => sum + score, 0) / bucket.scores.length) } : {}),
    ...(Object.keys(bucket.subjectScores).length ? {
      subjectScores: Object.fromEntries(Object.entries(bucket.subjectScores).map(([subjectId, values]) => [
        subjectId,
        Math.round(values.reduce((sum, score) => sum + score, 0) / values.length),
      ])),
    } : {}),
  }));

  return {
    timeframe,
    totalStudyHours: totalStudySeconds / 3600,
    averageScore: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : 0,
    activitiesCompleted: events.length,
    data,
  };
}

export function emptyDashboardSummary(userId: string): DashboardSummary {
  const empty = (timeframe: ProgressTimeframe) => ({ timeframe, totalStudyHours: 0, averageScore: 0, activitiesCompleted: 0, data: [] as ProgressDataPoint[] });
  return {
    userId,
    totalStudyHoursThisWeek: 0,
    averageQuizScore: 0,
    documentsIndexed: 0,
    topicSignals: [],
    recentActivities: [],
    nextActions: [],
    subjectProgress: [],
    studyStreakDays: 0,
    assignments: [],
    studyHeatmap: [],
    learningInsights: { strengths: [], weaknesses: [] },
    progressDataset: { daily: empty("daily"), weekly: empty("weekly"), monthly: empty("monthly"), yearly: empty("yearly") },
  };
}

/** Aggregates verified activity records; timeframe buckets never mix dates outside their range. */
export function aggregateDashboardData(source: DashboardSourceData, now = new Date()): DashboardSummary {
  const events = source.events.filter(
    (event) => event.userId === source.userId && Number.isFinite(Date.parse(event.occurredAt)) && isLearningEvent(event)
  );
  const sessions = source.sessions.filter((session) => Number.isFinite(session.activeSeconds) && session.activeSeconds > 0 && Number.isFinite(Date.parse(session.startedAt)));
  const allScores = events.map(getEventScore).filter((score): score is number => score !== undefined);
  const weekStart = startOfDay(now);
  weekStart.setDate(weekStart.getDate() - 6);
  const weekEvents = events.filter((event) => Date.parse(event.occurredAt) >= weekStart.getTime() && Date.parse(event.occurredAt) <= now.getTime());
  const weeklySessions = sessions.filter((session) => sessionTime(session) >= weekStart.getTime() && sessionTime(session) <= now.getTime());
  const weeklySeconds = weeklySessions.reduce((sum, session) => sum + session.activeSeconds, 0);

  const subjects = new Map(source.subjects.map((subject) => [subject.id, subject]));
  const subjectTitleOf = (id?: string | null) => (id ? subjects.get(id)?.title : undefined);

  // CPIE Learning Strengths & Weaknesses evaluation from actual assessment results
  const learningInsights = computeLearningInsights({
    events,
    attempts: source.attempts,
    subjects: source.subjects,
  });

  const topicSignals = learningInsights.weaknesses.map((w) => ({
    topic: w.topic,
    subjectId: w.subjectId,
    subjectTitle: w.subjectTitle,
    accuracyRate: w.accuracyRate,
    status: w.accuracyRate < 40 ? ("critical" as const) : ("needs_review" as const),
    lastTestedAt: w.lastTestedAt,
  }));

  const subjectActivity = new Map<string, { seconds: number; activities: number; files: number; scores: number[] }>();
  const subjectRecord = (id: string) => {
    const record = subjectActivity.get(id) ?? { seconds: 0, activities: 0, files: 0, scores: [] };
    subjectActivity.set(id, record);
    return record;
  };
  // Only real subjects get progress rows. Events/sessions referencing an
  // unknown subject id (deleted subject, filename/chat-title artefacts)
  // must never fabricate a subject entry.
  for (const session of sessions) {
    if (session.subjectId && subjects.has(session.subjectId)) subjectRecord(session.subjectId).seconds += session.activeSeconds;
  }
  for (const event of events) {
    if (!event.subjectId || !subjects.has(event.subjectId)) continue;
    const record = subjectRecord(event.subjectId);
    record.activities += 1;
    // Uploads alone are not learning; only AI-generated PDFs (analysis
    // artefacts) count here. Real file counts come from documentsBySubject.
    if (event.type === "pdf_saved") record.files += 1;
    const score = getEventScore(event);
    if (score !== undefined) record.scores.push(score);
  }
  const totalSubjectSeconds = [...subjectActivity.values()].reduce((sum, item) => sum + item.seconds, 0);
  const subjectProgress: SubjectProgressSummary[] = [...subjectActivity].map(([subjectId, item]) => ({
    subjectId,
    subjectTitle: subjectTitleOf(subjectId) || String(events.find((event) => event.subjectId === subjectId)?.metadata?.subjectTitle || "Subject"),
    ...(subjects.get(subjectId)?.color ? { subjectColor: subjects.get(subjectId)!.color } : {}),
    activeStudyHours: item.seconds / 3600,
    activityCount: item.activities,
    studyFiles: source.documentsBySubject?.[subjectId] ?? item.files,
    ...(item.scores.length ? { averageAssessmentScore: Math.round(item.scores.reduce((sum, score) => sum + score, 0) / item.scores.length) } : {}),
    activitySharePercent: totalSubjectSeconds ? Math.round((item.seconds / totalSubjectSeconds) * 100) : 0,
  })).sort((a, b) => b.activeStudyHours - a.activeStudyHours || b.activityCount - a.activityCount);

  // Dedupe legacy double-emissions (same action recorded under two keys)
  // before slicing, keeping the newest copy of each learning action.
  const seenActivities = new Set<string>();
  const dedupedWeekEvents = weekEvents
    .slice()
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .filter((event) => {
      const key = `${event.type}:${event.resourceId ?? event.id}:${event.subjectId ?? ""}`;
      if (seenActivities.has(key)) return false;
      seenActivities.add(key);
      return true;
    });
  const recentActivities = dedupedWeekEvents.slice(0, 15).map((event) => ({
    id: event.id,
    type: event.type === "assessment_completed" ? "quiz_attempt" as const : event.type === "topic_studied" ? "tutor_session" as const : event.type === "pdf_saved" ? "document_upload" as const : "output_saved" as const,
    title: String(event.metadata?.title ?? event.metadata?.topic ?? event.type.replaceAll("_", " ")),
    subjectTitle: subjectTitleOf(event.subjectId) || String(event.metadata?.subjectTitle || ""),
    subjectId: event.subjectId || "",
    timestamp: event.occurredAt,
    href: event.type === "assessment_completed" ? "/assessment" : event.section === "ai_tutor" ? "/tutor" : "/library",
    ...(getEventScore(event) !== undefined ? { score: getEventScore(event) } : {}),
  }));

  const decisions = (source.decisions || []).filter(
    (decision) =>
      decision.userId === source.userId &&
      decision.sourceSignalKeys.length > 0 &&
      // Never recommend studying/quizzing a casual-chat artefact topic.
      !(decision.topic && isCasualStoredTopic(decision.topic))
  );
  const nextActions = decisions
    .filter((decision) => decision.kind === "review_topic" || decision.kind === "generate_assessment")
    .filter((decision, index, list) => {
      // Collapse repetitive picks for the same topic/subject.
      const key = `${decision.kind}:${decision.topic ?? ""}:${decision.subjectId ?? ""}`;
      return list.findIndex((other) => `${other.kind}:${other.topic ?? ""}:${other.subjectId ?? ""}` === key) === index;
    })
    .slice(0, 3).map((decision) => ({
    id: decision.id,
    title: decision.title,
    description: decision.rationale,
    actionLabel: decision.targetSection === "skill_assessment" ? "Take Quiz" : "Open Tutor",
    href: decision.targetSection === "skill_assessment" ? "/assessment" : "/tutor",
    category: decision.kind === "generate_assessment" ? "take_quiz" as const : "review_topic" as const,
    subjectTitle: subjectTitleOf(decision.subjectId) || (decision.subjectId ? "" : "Comega AI"),
  }));

  const daysWithStudy = new Set(sessions.filter((session) => session.activeSeconds > 0).map((session) => {
    const date = new Date(sessionTime(session));
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }));
  let studyStreakDays = 0;
  const streakDate = startOfDay(now);
  while (daysWithStudy.has(`${streakDate.getFullYear()}-${streakDate.getMonth()}-${streakDate.getDate()}`)) {
    studyStreakDays += 1;
    streakDate.setDate(streakDate.getDate() - 1);
  }

  const averageQuizScore = allScores.length ? Math.round(allScores.reduce((sum, score) => sum + score, 0) / allScores.length) : 0;

  // Study heatmap: verified active seconds per local day, last 15 weeks.
  const heatmapDays: Array<{ date: string; seconds: number }> = [];
  {
    const secondsByDay = new Map<string, number>();
    for (const session of sessions) {
      const date = new Date(sessionTime(session));
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      secondsByDay.set(key, (secondsByDay.get(key) ?? 0) + session.activeSeconds);
    }
    const cursor = startOfDay(now);
    cursor.setDate(cursor.getDate() - (15 * 7 - 1));
    for (let i = 0; i < 15 * 7; i += 1) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
      heatmapDays.push({ date: key, seconds: secondsByDay.get(key) ?? 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  const progressDataset = {
    daily: buildProgress("daily", source, now),
    weekly: buildProgress("weekly", source, now),
    monthly: buildProgress("monthly", source, now),
    yearly: buildProgress("yearly", source, now),
  };
  return {
    userId: source.userId,
    totalStudyHoursThisWeek: weeklySeconds / 3600,
    averageQuizScore,
    documentsIndexed: source.documentCount,
    topicSignals,
    recentActivities,
    nextActions,
    subjectProgress,
    studyStreakDays,
    isTemporary: source.isTemporary,
    sessionId: source.sessionId,
    assignments: source.assignments || [],
    studyHeatmap: heatmapDays,
    progressDataset,
    learningInsights,
  };
}
