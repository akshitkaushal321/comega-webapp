export interface Exam {
  id: string;
  subjectId: string;
  title: string;
  date: string; // local calendar day, YYYY-MM-DD
  dailyMinutes: number;
  createdAt: string;
}

export type PlanTaskType = "study" | "flashcards" | "quiz" | "revision";

export interface PlanTask {
  id: string;
  examId: string;
  date: string; // local calendar day, YYYY-MM-DD
  type: PlanTaskType;
  topic: string;
  minutes: number;
  done: boolean;
}

export interface SubjectReadiness {
  subjectId: string;
  subjectTitle: string;
  percent: number;
  weakestTopic: string | null;
  topicCount: number;
}
