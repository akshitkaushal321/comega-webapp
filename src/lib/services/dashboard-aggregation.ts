import type {
  Assignment,
  DashboardSummary,
  ProgressDataPoint,
  ProgressTimeframe,
  SubjectProgressSummary,
} from "@/types/dashboard";
import type { CpieDecision, ComegaEvent } from "@/types/backend";
import { computeLearningInsights } from "@/lib/cpie/learning-insights";
import type { AssessmentAttempt } from "@/types/assessment";

export interface DashboardSourceData {
  userId: string;
  events: ComegaEvent[];
  sessions: Array<{ subjectId: string | null; startedAt: string; activeSeconds: number; status: string }>;
  subjects: Array<{ id: string; title: string; color?: string }>;
  documentCount: number;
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

export function buildProgress(timeframe: ProgressTimeframe, source: DashboardSourceData, now: Date) {
  const buckets = createBuckets(timeframe, now);
  const rangeStart = buckets[0]?.start.getTime() ?? now.getTime();
  const rangeEnd = now.getTime();
  const events = source.events.filter((event) => {
    const time = Date.parse(event.occurredAt);
    return event.userId === source.userId && time >= rangeStart && time <= rangeEnd;
  });
  const sessions = source.sessions.filter((session) => {
    const time = Date.parse(session.startedAt);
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
    const time = Date.parse(session.startedAt);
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
    learningInsights: { strengths: [], weaknesses: [] },
    progressDataset: { daily: empty("daily"), weekly: empty("weekly"), monthly: empty("monthly"), yearly: empty("yearly") },
  };
}

/** Aggregates verified activity records; timeframe buckets never mix dates outside their range. */
export function aggregateDashboardData(source: DashboardSourceData, now = new Date()): DashboardSummary {
  const events = source.events.filter((event) => event.userId === source.userId && Number.isFinite(Date.parse(event.occurredAt)));
  const sessions = source.sessions.filter((session) => Number.isFinite(session.activeSeconds) && session.activeSeconds > 0 && Number.isFinite(Date.parse(session.startedAt)));
  const allScores = events.map(getEventScore).filter((score): score is number => score !== undefined);
  const weekStart = startOfDay(now);
  weekStart.setDate(weekStart.getDate() - 6);
  const weekEvents = events.filter((event) => Date.parse(event.occurredAt) >= weekStart.getTime() && Date.parse(event.occurredAt) <= now.getTime());
  const weeklySessions = sessions.filter((session) => Date.parse(session.startedAt) >= weekStart.getTime() && Date.parse(session.startedAt) <= now.getTime());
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
  for (const session of sessions) if (session.subjectId) subjectRecord(session.subjectId).seconds += session.activeSeconds;
  for (const event of events) {
    if (!event.subjectId) continue;
    const record = subjectRecord(event.subjectId);
    record.activities += 1;
    if (event.type === "file_uploaded" || event.type === "pdf_saved") record.files += 1;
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
    studyFiles: item.files,
    ...(item.scores.length ? { averageAssessmentScore: Math.round(item.scores.reduce((sum, score) => sum + score, 0) / item.scores.length) } : {}),
    activitySharePercent: totalSubjectSeconds ? Math.round((item.seconds / totalSubjectSeconds) * 100) : 0,
  })).sort((a, b) => b.activeStudyHours - a.activeStudyHours || b.activityCount - a.activityCount);

  const recentActivities = weekEvents.slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 15).map((event) => ({
    id: event.id,
    type: event.type === "assessment_completed" ? "quiz_attempt" as const : event.type === "topic_studied" ? "tutor_session" as const : event.type === "file_uploaded" || event.type === "pdf_saved" ? "document_upload" as const : "output_saved" as const,
    title: String(event.metadata?.title ?? event.metadata?.topic ?? event.type.replaceAll("_", " ")),
    subjectTitle: subjectTitleOf(event.subjectId) || String(event.metadata?.subjectTitle || ""),
    subjectId: event.subjectId || "",
    timestamp: event.occurredAt,
    href: event.type === "assessment_completed" ? "/assessment" : event.section === "ai_tutor" ? "/tutor" : "/library",
    ...(getEventScore(event) !== undefined ? { score: getEventScore(event) } : {}),
  }));

  const decisions = (source.decisions || []).filter((decision) => decision.userId === source.userId && decision.sourceSignalKeys.length > 0);
  const nextActions = decisions.filter((decision) => decision.kind === "review_topic" || decision.kind === "generate_assessment").slice(0, 3).map((decision) => ({
    id: decision.id,
    title: decision.title,
    description: decision.rationale,
    actionLabel: decision.targetSection === "skill_assessment" ? "Take Quiz" : "Open Tutor",
    href: decision.targetSection === "skill_assessment" ? "/assessment" : "/tutor",
    category: decision.kind === "generate_assessment" ? "take_quiz" as const : "review_topic" as const,
    subjectTitle: subjectTitleOf(decision.subjectId) || (decision.subjectId ? "" : "Comega AI"),
  }));

  const daysWithStudy = new Set(sessions.filter((session) => session.activeSeconds > 0).map((session) => {
    const date = new Date(session.startedAt);
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }));
  let studyStreakDays = 0;
  const streakDate = startOfDay(now);
  while (daysWithStudy.has(`${streakDate.getFullYear()}-${streakDate.getMonth()}-${streakDate.getDate()}`)) {
    studyStreakDays += 1;
    streakDate.setDate(streakDate.getDate() - 1);
  }

  const averageQuizScore = allScores.length ? Math.round(allScores.reduce((sum, score) => sum + score, 0) / allScores.length) : 0;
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
    progressDataset,
    learningInsights,
  };
}
