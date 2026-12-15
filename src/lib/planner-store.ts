import type { Exam, PlanTask } from "@/types/planner";
import { localDay } from "@/lib/planner";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";

export const PLANNER_STORAGE_KEYS = {
  EXAMS: "comega_planner_exams",
  TASKS: "comega_planner_tasks",
} as const;

export const PLANNER_UPDATED_EVENT = "comega_planner_updated";

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent(PLANNER_UPDATED_EVENT));
    queuePlannerRemoteSync();
  } catch (error) {
    console.warn("Could not save planner data:", error);
  }
}

/* ─── Cross-device sync ────────────────────────────────────────────────────
 * Local storage stays the instant source; signed-in users also mirror exams
 * and tasks to `planner_exams` / `planner_tasks` (RLS-scoped to their user).
 * Until those tables are applied (migration proposed separately), every
 * remote call warns once and the planner keeps working purely locally.
 */
let suppressPlannerSync = false;
let plannerSyncTimer: ReturnType<typeof setTimeout> | null = null;
let plannerSyncWarned = false;

function warnPlannerSyncOnce(message: string): void {
  if (plannerSyncWarned) return;
  plannerSyncWarned = true;
  console.warn(`Planner sync unavailable (local data unaffected): ${message}`);
}

async function plannerUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

function queuePlannerRemoteSync(): void {
  if (suppressPlannerSync) return;
  if (plannerSyncTimer) clearTimeout(plannerSyncTimer);
  plannerSyncTimer = setTimeout(() => {
    plannerSyncTimer = null;
    void syncPlannerToRemote();
  }, 800);
}

async function syncPlannerToRemote(): Promise<void> {
  const userId = await plannerUserId();
  if (!userId) return;
  const exams = getStoredExams();
  const tasks = getStoredPlanTasks();
  const nowIso = new Date().toISOString();

  const examRows = exams.map((exam) => ({
    id: exam.id,
    user_id: userId,
    subject_id: exam.subjectId,
    title: exam.title,
    exam_date: exam.date,
    daily_minutes: exam.dailyMinutes,
    created_at: exam.createdAt,
    updated_at: nowIso,
  }));
  const taskRows = tasks.map((task) => ({
    id: task.id,
    user_id: userId,
    exam_id: task.examId,
    task_date: task.date,
    task_type: task.type,
    topic: task.topic,
    minutes: task.minutes,
    done: task.done,
    updated_at: nowIso,
  }));

  try {
    if (examRows.length > 0) {
      const { error } = await supabase.from("planner_exams").upsert(examRows, { onConflict: "id" });
      if (error) return warnPlannerSyncOnce(error.message);
    }
    if (taskRows.length > 0) {
      const { error } = await supabase.from("planner_tasks").upsert(taskRows, { onConflict: "id" });
      if (error) return warnPlannerSyncOnce(error.message);
    }

    // Remove remote rows that no longer exist locally (deletions sync too).
    const [remoteExams, remoteTasks] = await Promise.all([
      supabase.from("planner_exams").select("id").eq("user_id", userId),
      supabase.from("planner_tasks").select("id").eq("user_id", userId),
    ]);
    if (remoteExams.error || remoteTasks.error) {
      return warnPlannerSyncOnce((remoteExams.error || remoteTasks.error)?.message ?? "unknown error");
    }
    const localTaskIds = new Set(tasks.map((task) => task.id));
    const staleTaskIds = (remoteTasks.data ?? []).map((row) => row.id).filter((id) => !localTaskIds.has(id));
    if (staleTaskIds.length > 0) {
      await supabase.from("planner_tasks").delete().eq("user_id", userId).in("id", staleTaskIds);
    }
    const localExamIds = new Set(exams.map((exam) => exam.id));
    const staleExamIds = (remoteExams.data ?? []).map((row) => row.id).filter((id) => !localExamIds.has(id));
    if (staleExamIds.length > 0) {
      await supabase.from("planner_exams").delete().eq("user_id", userId).in("id", staleExamIds);
    }
  } catch (error) {
    warnPlannerSyncOnce(error instanceof Error ? error.message : String(error));
  }
}

/** Merge planner rows created on other devices into the local store. */
export async function loadPlannerFromRemote(): Promise<void> {
  const userId = await plannerUserId();
  if (!userId) return;
  try {
    const [examsResult, tasksResult] = await Promise.all([
      supabase.from("planner_exams").select("id,subject_id,title,exam_date,daily_minutes,created_at").eq("user_id", userId),
      supabase.from("planner_tasks").select("id,exam_id,task_date,task_type,topic,minutes,done").eq("user_id", userId),
    ]);
    if (examsResult.error || tasksResult.error) {
      warnPlannerSyncOnce((examsResult.error || tasksResult.error)?.message ?? "unknown error");
      return;
    }

    const remoteExams: Exam[] = (examsResult.data ?? []).map((row) => ({
      id: row.id,
      subjectId: row.subject_id ?? "",
      title: row.title ?? "",
      date: row.exam_date ?? "",
      dailyMinutes: row.daily_minutes ?? 0,
      createdAt: row.created_at ?? new Date().toISOString(),
    }));
    const remoteTasks: PlanTask[] = (tasksResult.data ?? []).map((row) => ({
      id: row.id,
      examId: row.exam_id ?? "",
      date: row.task_date ?? "",
      type: row.task_type ?? "study",
      topic: row.topic ?? "",
      minutes: row.minutes ?? 0,
      done: Boolean(row.done),
    }));

    if (remoteExams.length === 0 && remoteTasks.length === 0) return;

    const mergeById = <T extends { id: string }>(local: T[], remote: T[]): T[] => {
      const byId = new Map(local.map((item) => [item.id, item]));
      for (const item of remote) byId.set(item.id, item);
      return [...byId.values()];
    };

    suppressPlannerSync = true;
    try {
      write(PLANNER_STORAGE_KEYS.EXAMS, mergeById(getStoredExams(), remoteExams));
      write(PLANNER_STORAGE_KEYS.TASKS, mergeById(getStoredPlanTasks(), remoteTasks));
    } finally {
      suppressPlannerSync = false;
    }
  } catch (error) {
    warnPlannerSyncOnce(error instanceof Error ? error.message : String(error));
  }
}

export function getStoredExams(): Exam[] {
  return read<Exam[]>(PLANNER_STORAGE_KEYS.EXAMS, []);
}

export function getStoredPlanTasks(): PlanTask[] {
  return read<PlanTask[]>(PLANNER_STORAGE_KEYS.TASKS, []);
}

export function saveExam(exam: Exam): void {
  const exams = getStoredExams();
  write(PLANNER_STORAGE_KEYS.EXAMS, [exam, ...exams.filter((item) => item.id !== exam.id)]);
}

export function deleteExam(examId: string): void {
  write(PLANNER_STORAGE_KEYS.EXAMS, getStoredExams().filter((exam) => exam.id !== examId));
  write(PLANNER_STORAGE_KEYS.TASKS, getStoredPlanTasks().filter((task) => task.examId !== examId));
}

export function savePlanTasks(tasks: PlanTask[]): void {
  write(PLANNER_STORAGE_KEYS.TASKS, tasks);
}

export function setTaskDone(taskId: string, done: boolean): void {
  const tasks = getStoredPlanTasks().map((task) => (task.id === taskId ? { ...task, done } : task));
  write(PLANNER_STORAGE_KEYS.TASKS, tasks);
}

export function rescheduleTaskToToday(taskId: string): void {
  const today = localDay();
  const tasks = getStoredPlanTasks().map((task) =>
    task.id === taskId ? { ...task, date: today } : task
  );
  write(PLANNER_STORAGE_KEYS.TASKS, tasks);
}
