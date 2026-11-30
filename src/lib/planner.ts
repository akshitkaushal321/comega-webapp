import type { Exam, PlanTask, PlanTaskType, SubjectReadiness } from "../types/planner";

/** All dates are local calendar days in YYYY-MM-DD form. */
export function localDay(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(day: string, count: number): string {
  const date = parseDay(day);
  date.setDate(date.getDate() + count);
  return localDay(date);
}

export function daysBetween(from: string, to: string): number {
  const a = parseDay(from).getTime();
  const b = parseDay(to).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function formatDay(day: string): string {
  return parseDay(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

/** Latest known score per topic from stored quiz attempts. Untested topics score 0. */
export interface TopicScore {
  topic: string;
  score: number;
}

interface AttemptLike {
  assessmentId: string;
  subjectId?: string;
  completedAt: string;
  topicAccuracy?: Record<string, number>;
  weakTopics?: string[];
  score: number;
}

interface QuestionLike {
  assessmentId: string;
  topic: string;
}

export function topicScoresForSubject(
  subjectId: string,
  attempts: AttemptLike[],
  questions: QuestionLike[],
  extraTopics: string[] = []
): TopicScore[] {
  const topics = new Set<string>(extraTopics);
  for (const q of questions) topics.add(q.topic);

  const byAssessment = new Map<string, QuestionLike[]>();
  for (const q of questions) {
    const list = byAssessment.get(q.assessmentId) || [];
    list.push(q);
    byAssessment.set(q.assessmentId, list);
  }

  const scores = new Map<string, number>();
  const ordered = [...attempts]
    .filter((a) => !a.subjectId || a.subjectId === subjectId)
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt));

  for (const attempt of ordered) {
    const attemptTopics = new Set<string>(Object.keys(attempt.topicAccuracy || {}));
    for (const q of byAssessment.get(attempt.assessmentId) || []) attemptTopics.add(q.topic);
    for (const topic of attempt.weakTopics || []) attemptTopics.add(topic);
    for (const topic of attemptTopics) {
      const score = attempt.topicAccuracy?.[topic] ?? (attempt.weakTopics?.includes(topic) ? 0 : attempt.score);
      scores.set(topic, score);
    }
  }

  const all = [...topics].filter(Boolean);
  const list: TopicScore[] = all.map((topic) => ({ topic, score: scores.get(topic) ?? 0 }));
  list.sort((a, b) => a.score - b.score || a.topic.localeCompare(b.topic));
  return list;
}

export function readinessForSubject(
  subjectId: string,
  subjectTitle: string,
  attempts: AttemptLike[],
  questions: QuestionLike[],
  extraTopics: string[] = []
): SubjectReadiness {
  const list = topicScoresForSubject(subjectId, attempts, questions, extraTopics);
  const percent = list.length ? Math.round(list.reduce((sum, t) => sum + t.score, 0) / list.length) : 0;
  return {
    subjectId,
    subjectTitle,
    percent,
    weakestTopic: list[0]?.topic ?? null,
    topicCount: list.length,
  };
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "topic";
}

function allocate(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const values = weights.map((w) => Math.floor((total * w) / sum));
  let remainder = total - values.reduce((a, b) => a + b, 0);
  for (let i = 0; remainder > 0; i = (i + 1) % values.length, remainder--) values[i] += 1;
  return values;
}

export interface GeneratePlanInput {
  exam: Exam;
  topics: TopicScore[];
  hasFlashcards: boolean;
  today?: string;
  /** Completed tasks are preserved; only the rest are regenerated. */
  preserveCompleted?: PlanTask[];
}

/** Rule-based study plan. Pure: no Date.now(), no storage, no side effects. */
export function generatePlan({
  exam,
  topics,
  hasFlashcards,
  today = localDay(),
  preserveCompleted = [],
}: GeneratePlanInput): PlanTask[] {
  const daysLeft = daysBetween(today, exam.date);
  if (daysLeft <= 0) return preserveCompleted.filter((t) => t.done);

  const sorted = [...topics].sort((a, b) => a.score - b.score || a.topic.localeCompare(b.topic));
  const queue = sorted.length ? sorted : [{ topic: "Core concepts", score: 0 }];
  const cap = Math.max(15, exam.dailyMinutes);
  const tasks: PlanTask[] = [];
  let topicIndex = 0;

  const push = (day: string, type: PlanTaskType, topic: string, minutes: number) => {
    tasks.push({
      id: `task-${slug(exam.id)}-${day}-${type}-${slug(topic)}`,
      examId: exam.id,
      date: day,
      type,
      topic,
      minutes,
      done: false,
    });
  };

  for (let dayIndex = 0; dayIndex < daysLeft; dayIndex++) {
    const day = addDays(today, dayIndex);
    const isFinalDay = dayIndex === daysLeft - 1;
    const isRevisionDay = dayIndex >= daysLeft - 2;

    if (isRevisionDay) {
      const weakest = queue[topicIndex % queue.length].topic;
      topicIndex += 1;
      const types: PlanTaskType[] = isFinalDay ? ["revision", "quiz"] : ["revision"];
      const topicsForDay = isFinalDay ? [weakest, "Mock Test"] : [weakest];
      const minutes = allocate(cap, isFinalDay ? [0.5, 0.5] : [1]);
      types.forEach((type, i) => push(day, type, topicsForDay[i], minutes[i]));
      continue;
    }

    const studyTopic = queue[topicIndex % queue.length].topic;
    topicIndex += 1;
    const types: PlanTaskType[] = ["study"];
    const topicsForDay = [studyTopic];
    if (hasFlashcards) {
      types.push("flashcards");
      topicsForDay.push(studyTopic);
    }
    if (dayIndex % 3 === 2) {
      types.push("quiz");
      topicsForDay.push(studyTopic);
    }
    const weights = types.map((type) => (type === "study" ? 0.5 : type === "flashcards" ? 0.25 : 0.25));
    const minutes = allocate(cap, weights);
    types.forEach((type, i) => push(day, type, topicsForDay[i], minutes[i]));
  }

  // Preserve completed work: match by day + type + topic, otherwise keep it.
  const completed = preserveCompleted.filter((t) => t.done);
  const result = tasks.map((task) => {
    const match = completed.find((t) => t.date === task.date && t.type === task.type && t.topic === task.topic);
    return match ? { ...task, id: match.id, done: true, minutes: match.minutes } : task;
  });
  const matchedIds = new Set(result.filter((t) => t.done).map((t) => t.id));
  for (const task of completed) {
    if (!matchedIds.has(task.id)) result.push(task);
  }
  return result;
}

export function tasksForDay(tasks: PlanTask[], day: string): PlanTask[] {
  return tasks.filter((task) => task.date === day);
}

export function minutesForDay(tasks: PlanTask[], day: string): number {
  return tasksForDay(tasks, day).reduce((sum, task) => sum + task.minutes, 0);
}

export function readinessLabel(percent: number, daysLeft: number): "On track" | "Needs focus" | "Exam soon" {
  if (daysLeft <= 3) return "Exam soon";
  return percent >= 70 ? "On track" : "Needs focus";
}
