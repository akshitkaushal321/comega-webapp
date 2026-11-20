export type StudySection = "ai_tutor" | "subject_library" | "skill_assessments";
export type StudySessionStatus = "active" | "paused" | "completed";

export interface StudySession {
  id: string;
  userId: string;
  section: StudySection;
  subjectId: string | null;
  startedAt: string;
  lastActiveAt: string;
  activeSeconds: number;
  status: StudySessionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StudySessionTrackerOptions {
  /** Authenticated Supabase user ID; used only to scope per-user browser recovery state. */
  userId: string;
  section: StudySection;
  subjectId?: string | null;
}
