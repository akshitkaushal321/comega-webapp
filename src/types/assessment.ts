export type QuizDifficulty = "easy" | "medium" | "hard";
export type AssessmentMode = "standard" | "adaptive" | "explain_it_back";
export type ConfidenceLevel = "low" | "medium" | "high";

export interface ExplainItBackSubmission {
  questionId: string;
  concept: string;
  userExplanation: string;
  score: number; // 0 - 100
  strengths: string[];
  missingPoints: string[];
  clarityFeedback: string;
  suggestedExplanation: string;
}

export interface QuizQuestion {
  id: string;
  assessmentId: string;
  version: number;
  topic: string;
  prompt: string;
  choices: string[];
  answerKey: number; // index of correct choice
  rationale: string;
  difficulty?: QuizDifficulty;
  questionType?: "mcq" | "true_false" | "application" | "short_answer" | "explain_it_back" | "long_form";
  keyPoints?: string[]; // for long-form / Explain It Back evaluation
  sampleAnswer?: string; // model answer for long-form review
  /** Short quote/paraphrase from the student's material supporting the answer. */
  evidence?: string;
  sourceDocumentId?: string;
  sourcePageLocator?: number | string;
  sourceUrl?: string;
}

export interface Assessment {
  id: string;
  subjectId: string;
  title: string;
  totalQuestions: number;
  difficulty: QuizDifficulty;
  mode?: AssessmentMode;
  configuration: {
    targetTopics: string[];
    timeLimitMinutes?: number;
    mode?: AssessmentMode;
  };
  createdAt: string;
}

export interface AssessmentAttempt {
  id: string;
  assessmentId: string;
  userId: string;
  responses: Record<string, number>; // questionId or index -> chosen choice index
  confidences?: Record<string, ConfidenceLevel>; // questionId or index -> confidence
  explainSubmissions?: Record<string, ExplainItBackSubmission>;
  timeSpentSeconds?: number;
  score: number; // e.g. 80 (%) or total correct
  total: number;
  weakTopics: string[];
  feedbackSummary: string;
  completedAt: string;
  topicAccuracy?: Record<string, number>;
  subjectId?: string;
  subjectTitle?: string;
  mode?: AssessmentMode;
}

export interface MistakeNotebookItem {
  id: string;
  questionId: string;
  assessmentId: string;
  subjectId: string;
  subjectTitle: string;
  topic: string;
  prompt: string;
  choices: string[];
  userChoice: number;
  answerKey: number;
  rationale: string;
  sourcePageLocator?: number | string;
  confidence?: ConfidenceLevel;
  attemptedAt: string;
  repeatedCount: number;
  resolved: boolean;
}

export interface MetacognitiveMatrix {
  masteredCount: number; // High conf + Correct
  misconceptionsCount: number; // High conf + Incorrect
  luckyGuessesCount: number; // Low/Med conf + Correct
  knowledgeGapsCount: number; // Low/Med conf + Incorrect
}

export interface TopicSignal {
  topic: string;
  subjectId: string;
  subjectTitle: string;
  accuracyRate?: number; // only shown when the assessment provides topic-level evidence
  status: "strong" | "needs_review" | "critical";
  lastTestedAt: string;
}
