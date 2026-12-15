import { TopicSignal } from "./assessment";

export interface RecentActivityItem {
  id: string;
  type: "quiz_attempt" | "tutor_session" | "document_upload" | "output_saved";
  title: string;
  subjectTitle: string;
  subjectId: string;
  timestamp: string;
  href: string;
  score?: number;
}

export interface NextActionRecommendation {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  href: string;
  category: "review_topic" | "resume_chat" | "take_quiz";
  subjectTitle: string;
}

export type ProgressTimeframe = "daily" | "weekly" | "monthly" | "yearly";

export type AssignmentStatus = "pending" | "in_progress" | "completed";

export interface Assignment {
  id: string;
  userId: string;
  subjectId: string;
  subjectTitle: string;
  title: string;
  description: string;
  dueDate: string;
  status: AssignmentStatus;
  priority?: "low" | "medium" | "high";
  createdAt: string;
}

export interface ProgressDataPoint {
  label: string;
  studyHours: number;
  quizScore?: number;
  activitiesCount: number;
  /** Average verified assessment score for this subject and time bucket. */
  subjectScores?: Record<string, number>;
}

export interface StudentProgressMetrics {
  timeframe: ProgressTimeframe;
  totalStudyHours: number;
  averageScore: number;
  activitiesCompleted: number;
  data: ProgressDataPoint[];
}

export interface SubjectProgressSummary {
  subjectId: string;
  subjectTitle: string;
  /** Own color for this subject, resolved from the subject record when available. */
  subjectColor?: string;
  activeStudyHours: number;
  activityCount: number;
  studyFiles: number;
  averageAssessmentScore?: number;
  activitySharePercent: number;
}

export interface LearningTopicInsight {
  topic: string;
  subjectId: string;
  subjectTitle: string;
  accuracyRate: number; // 0-100%
  attemptCount: number; // number of attempts that tested this topic
  totalQuestions: number; // total questions answered
  correctQuestions: number; // correct questions
  repeatedMistakes: number; // number of attempts with mistakes on this topic
  trend: "improving" | "declining" | "consistent";
  explanation: string;
  recommendation?: string; // only for weak topics
  recommendationHref?: string;
  recommendationAction?: string;
  status: "strength" | "weakness";
  lastTestedAt: string;
}

export interface LearningInsights {
  strengths: LearningTopicInsight[];
  weaknesses: LearningTopicInsight[];
}

export interface StudyHeatmapDay {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  /** Verified active study seconds for that day. */
  seconds: number;
}

export interface DashboardSummary {
  userId: string;
  totalStudyHoursThisWeek: number;
  averageQuizScore: number;
  documentsIndexed: number;
  topicSignals: TopicSignal[];
  recentActivities: RecentActivityItem[];
  nextActions: NextActionRecommendation[];
  subjectProgress?: SubjectProgressSummary[];
  studyStreakDays?: number;
  /** Per-day verified study seconds for the activity heatmap (oldest → newest). */
  studyHeatmap?: StudyHeatmapDay[];
  isTemporary?: boolean;
  sessionId?: string;
  assignments?: Assignment[];
  progressDataset: Record<ProgressTimeframe, StudentProgressMetrics>;
  learningInsights?: LearningInsights;
}
