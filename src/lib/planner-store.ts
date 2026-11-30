import type { Exam, PlanTask } from "@/types/planner";
import { localDay } from "@/lib/planner";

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
  } catch (error) {
    console.warn("Could not save planner data:", error);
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
