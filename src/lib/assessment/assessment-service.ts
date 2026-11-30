import type {
  Assessment,
  AssessmentMode,
  ConfidenceLevel,
  ExplainItBackSubmission,
  MetacognitiveMatrix,
  MistakeNotebookItem,
  QuizDifficulty,
  QuizQuestion,
} from "@/types/assessment";
import { generateQuizQuestionsForSubject } from "./mock-assessment-data";
import { getStoredSubjects } from "@/lib/subject-store";

export const ASSESSMENT_STORAGE_KEYS = {
  MISTAKE_NOTEBOOK: "comega_mistake_notebook",
  ASSESSMENTS: "comega_assessments",
  ACTIVE_QUIZ: "comega_active_quiz_session",
} as const;

/**
 * Creates and stores a new assessment with its tailored question set.
 * Ready for immediate execution without network roundtrips.
 */
export function createAssessmentQuiz(params: {
  subjectId: string;
  subjectTitle?: string;
  difficulty?: QuizDifficulty;
  questionCount?: number;
  mode?: AssessmentMode;
  timeLimitMinutes?: number;
  questions?: QuizQuestion[];
}): { assessment: Assessment; questions: QuizQuestion[] } {
  const {
    subjectId,
    subjectTitle,
    difficulty = "medium",
    questionCount = 5,
    mode = "standard",
    timeLimitMinutes,
    questions: suppliedQuestions,
  } = params;

  const subjects = getStoredSubjects();
  const matchedSubject = subjects.find((s) => s.id === subjectId);
  const resolvedTitle = subjectTitle || matchedSubject?.title || "Practice Assessment";

  const questions = suppliedQuestions?.length
    ? suppliedQuestions
    : generateQuizQuestionsForSubject({
        subjectId,
        subjectTitle: resolvedTitle,
        difficulty,
        questionCount,
        mode,
      });

  const assessmentId = `quiz-${Date.now()}`;
  // Re-map questions to share the exact assessmentId
  const finalQuestions = questions.map((q, idx) => ({
    ...q,
    id: `q-${assessmentId}-${idx + 1}`,
    assessmentId,
  }));

  const assessment: Assessment = {
    id: assessmentId,
    subjectId,
    title: `${resolvedTitle} ${mode === "explain_it_back" ? "Concept Mastery" : mode === "adaptive" ? "Adaptive Quiz" : "Practice Quiz"}`,
    totalQuestions: finalQuestions.length,
    difficulty,
    mode,
    configuration: {
      targetTopics: Array.from(new Set(finalQuestions.map((q) => q.topic))),
      timeLimitMinutes,
      mode,
    },
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    try {
      // 1. Save questions under their assessment id
      localStorage.setItem(`comega_quiz_questions_${assessmentId}`, JSON.stringify(finalQuestions));

      // 2. Add assessment to list of assessments
      const rawAssessments = localStorage.getItem("comega_assessments");
      const currentList: Assessment[] = rawAssessments ? JSON.parse(rawAssessments) : [];
      const updated = [assessment, ...currentList.filter((a) => a.id !== assessmentId)];
      localStorage.setItem("comega_assessments", JSON.stringify(updated));

      window.dispatchEvent(new CustomEvent("comega_assessments_updated"));
    } catch (e) {
      console.warn("Failed to save quiz in localStorage:", e);
    }
  }

  return { assessment, questions: finalQuestions };
}

/**
 * Evaluates an "Explain It Back" conceptual response using semantic keyword
 * and rubric matching, providing constructive AI-style grading and feedback.
 */
export function evaluateExplainItBack(params: {
  questionId: string;
  concept: string;
  userExplanation: string;
  keyPoints?: string[];
  rationale?: string;
}): ExplainItBackSubmission {
  const { questionId, concept, userExplanation, keyPoints = [], rationale = "" } = params;
  const trimmed = userExplanation.trim();

  if (trimmed.length < 15) {
    return {
      questionId,
      concept,
      userExplanation: trimmed,
      score: 25,
      strengths: ["Attempted an explanation"],
      missingPoints: keyPoints.length > 0 ? keyPoints : ["Clear definition of core terms", "Explanation of mechanism"],
      clarityFeedback: "Your explanation is very brief. Try to explain the mechanism and why it matters in your own words.",
      suggestedExplanation: rationale || "A complete explanation breaks the concept into its fundamental truths and explains the underlying cause.",
    };
  }

  const lowerExplanation = trimmed.toLowerCase();
  const coveredPoints: string[] = [];
  const missingPoints: string[] = [];

  for (const point of keyPoints) {
    const pointKeywords = point
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const matches = pointKeywords.filter((kw) => lowerExplanation.includes(kw));
    if (matches.length >= Math.min(2, Math.ceil(pointKeywords.length * 0.4))) {
      coveredPoints.push(point);
    } else {
      missingPoints.push(point);
    }
  }

  // Calculate score based on covered points and length/depth
  const pointCoverage = keyPoints.length > 0 ? coveredPoints.length / keyPoints.length : 0.7;
  const lengthBonus = Math.min(20, Math.floor(trimmed.length / 15));
  const rawScore = Math.round(pointCoverage * 80 + lengthBonus);
  const finalScore = Math.max(30, Math.min(95, rawScore));

  const strengths: string[] = [];
  if (trimmed.length > 80) strengths.push("Articulated a detailed conceptual description");
  if (coveredPoints.length > 0) strengths.push(`Addressed key elements: ${coveredPoints.slice(0, 2).join("; ")}`);
  if (strengths.length === 0) strengths.push("Expressed core intuition");

  let clarityFeedback = "Good conceptual framing. Keep practicing using simpler metaphors to solidify intuition.";
  if (finalScore >= 80) {
    clarityFeedback = "Excellent, lucid explanation! You demonstrate solid command of the underlying principles without relying on jargon.";
  } else if (finalScore < 60) {
    clarityFeedback = "You have the basic idea, but several core elements are missing. Review the model explanation below to close the gap.";
  }

  return {
    questionId,
    concept,
    userExplanation: trimmed,
    score: finalScore,
    strengths,
    missingPoints: missingPoints.length > 0 ? missingPoints : ["Edge cases or alternative perspectives"],
    clarityFeedback,
    suggestedExplanation: rationale || "A thorough explanation builds from fundamental axioms, articulates the primary mechanism, and contextualizes its impact.",
  };
}

/**
 * Retrieves all tracked mistakes from the Mistake Notebook.
 */
export function getMistakeNotebookItems(): MistakeNotebookItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(ASSESSMENT_STORAGE_KEYS.MISTAKE_NOTEBOOK);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Records or updates a mistake in the Mistake Notebook.
 * Detects repeated mistakes on the same question or topic.
 */
export function recordMistake(
  item: Omit<MistakeNotebookItem, "id" | "attemptedAt" | "repeatedCount" | "resolved">
): MistakeNotebookItem[] {
  if (typeof window === "undefined") return [];
  try {
    const list = getMistakeNotebookItems();
    const existingIndex = list.findIndex(
      (m) => m.prompt === item.prompt || (m.questionId && m.questionId === item.questionId)
    );

    let updatedList: MistakeNotebookItem[];
    if (existingIndex >= 0) {
      const existing = list[existingIndex];
      const updatedItem: MistakeNotebookItem = {
        ...existing,
        ...item,
        repeatedCount: existing.repeatedCount + 1,
        resolved: false, // Re-opens if repeated
        attemptedAt: new Date().toISOString(),
      };
      updatedList = [updatedItem, ...list.filter((_, idx) => idx !== existingIndex)];
    } else {
      const newItem: MistakeNotebookItem = {
        ...item,
        id: `mst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        repeatedCount: 1,
        resolved: false,
        attemptedAt: new Date().toISOString(),
      };
      updatedList = [newItem, ...list];
    }

    localStorage.setItem(ASSESSMENT_STORAGE_KEYS.MISTAKE_NOTEBOOK, JSON.stringify(updatedList));
    window.dispatchEvent(new CustomEvent("comega_mistakes_updated"));
    return updatedList;
  } catch {
    return [];
  }
}

/**
 * Toggles a mistake item's resolved/mastered status.
 */
export function toggleMistakeResolved(id: string): MistakeNotebookItem[] {
  if (typeof window === "undefined") return [];
  try {
    const list = getMistakeNotebookItems();
    const updated = list.map((m) => (m.id === id ? { ...m, resolved: !m.resolved } : m));
    localStorage.setItem(ASSESSMENT_STORAGE_KEYS.MISTAKE_NOTEBOOK, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("comega_mistakes_updated"));
    return updated;
  } catch {
    return [];
  }
}

/**
 * Deletes a mistake from the Mistake Notebook.
 */
export function deleteMistakeItem(id: string): MistakeNotebookItem[] {
  if (typeof window === "undefined") return [];
  try {
    const list = getMistakeNotebookItems();
    const updated = list.filter((m) => m.id !== id);
    localStorage.setItem(ASSESSMENT_STORAGE_KEYS.MISTAKE_NOTEBOOK, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("comega_mistakes_updated"));
    return updated;
  } catch {
    return [];
  }
}

/**
 * Creates a focused practice quiz consisting directly of mistakes saved in the Mistake Notebook.
 */
export function generateMistakesPracticeQuiz(subjectId?: string): {
  assessment: Assessment;
  questions: QuizQuestion[];
} | null {
  const allMistakes = getMistakeNotebookItems().filter((m) => !m.resolved);
  const filtered = subjectId ? allMistakes.filter((m) => m.subjectId === subjectId) : allMistakes;

  if (filtered.length === 0) return null;

  const assessmentId = `quiz-mistakes-${Date.now()}`;
  const questions: QuizQuestion[] = filtered.slice(0, 10).map((m, idx) => ({
    id: `q-${assessmentId}-${idx + 1}`,
    assessmentId,
    version: 1,
    topic: m.topic,
    prompt: m.prompt,
    choices: m.choices,
    answerKey: m.answerKey,
    rationale: m.rationale,
    difficulty: "medium",
    sourcePageLocator: m.sourcePageLocator,
  }));

  const assessment: Assessment = {
    id: assessmentId,
    subjectId: filtered[0]?.subjectId || "general",
    title: "Mistake Notebook Practice Quiz",
    totalQuestions: questions.length,
    difficulty: "medium",
    mode: "standard",
    configuration: {
      targetTopics: Array.from(new Set(questions.map((q) => q.topic))),
      mode: "standard",
    },
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(`comega_quiz_questions_${assessmentId}`, JSON.stringify(questions));
      const raw = localStorage.getItem("comega_assessments");
      const list: Assessment[] = raw ? JSON.parse(raw) : [];
      localStorage.setItem("comega_assessments", JSON.stringify([assessment, ...list]));
      window.dispatchEvent(new CustomEvent("comega_assessments_updated"));
    } catch {}
  }

  return { assessment, questions };
}

/**
 * Calculates metacognitive confidence vs accuracy analysis:
 * - Mastered: High confidence + Correct answer
 * - Misconception: High confidence + Incorrect answer (needs urgent fix!)
 * - Lucky Guess: Low/Med confidence + Correct answer
 * - Knowledge Gap: Low/Med confidence + Incorrect answer
 */
export function calculateMetacognitiveMatrix(params: {
  questions: QuizQuestion[];
  responses: Record<number | string, number>;
  confidences?: Record<number | string, ConfidenceLevel>;
}): MetacognitiveMatrix {
  const { questions, responses, confidences = {} } = params;

  let masteredCount = 0;
  let misconceptionsCount = 0;
  let luckyGuessesCount = 0;
  let knowledgeGapsCount = 0;

  questions.forEach((q, idx) => {
    const userChoice = responses[idx] !== undefined ? responses[idx] : responses[q.id];
    const isCorrect = userChoice === q.answerKey;
    const confidence = confidences[idx] || confidences[q.id] || "medium";

    if (confidence === "high") {
      if (isCorrect) masteredCount += 1;
      else misconceptionsCount += 1;
    } else {
      if (isCorrect) luckyGuessesCount += 1;
      else knowledgeGapsCount += 1;
    }
  });

  return {
    masteredCount,
    misconceptionsCount,
    luckyGuessesCount,
    knowledgeGapsCount,
  };
}
