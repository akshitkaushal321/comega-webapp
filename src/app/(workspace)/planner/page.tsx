"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Layers3,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { PageTransition } from "@/components/layout/page-transition";
import { useAuth } from "@/components/auth/auth-provider";
import { getApiAuthHeaders } from "@/lib/api-auth-client";
import {
  createAssessmentQuiz,
  evaluateExplainItBack,
} from "@/lib/assessment/assessment-service";
import { getStoredFlashcardDecks } from "@/lib/flashcards/flashcard-store";
import {
  getStoredAssessments,
  getStoredOutputs,
  getStoredQuizAttempts,
  getStoredQuizQuestions,
  recordQuizAttempt,
} from "@/lib/starter-data";
import { getStoredSubjects, getStoredDocuments } from "@/lib/subject-store";
import { buildSubjectContext, isDocumentReadable } from "@/lib/library/subject-context";
import {
  deleteExam,
  getStoredExams,
  getStoredPlanTasks,
  loadPlannerFromRemote,
  rescheduleTaskToToday,
  saveExam,
  savePlanTasks,
  setTaskDone,
} from "@/lib/planner-store";
import {
  addDays,
  daysBetween,
  formatDay,
  generatePlan,
  localDay,
  minutesForDay,
  readinessForSubject,
  readinessLabel,
  tasksForDay,
  topicScoresForSubject,
} from "@/lib/planner";
import type { Exam, PlanTask, PlanTaskType } from "@/types/planner";
import type { AssessmentAttempt, QuizQuestion } from "@/types/assessment";
import type { FlashcardDeck } from "@/types/flashcard";
import type { StudyOutput, Subject } from "@/types/subject";

interface MockState {
  examId: string;
  assessmentId: string;
  questions: QuizQuestion[];
  answers: Record<number, number>;
  written: Record<number, string>;
  index: number;
  deadline: number;
  remaining: number;
}

const TYPE_META: Record<PlanTaskType, { label: string; badge: string; icon: typeof BookOpen }> = {
  study: {
    label: "Study",
    badge: "bg-[#579BFF]/10 text-[#579BFF] border border-[#579BFF]/20",
    icon: BookOpen,
  },
  flashcards: {
    label: "Flashcards",
    badge: "bg-[#55C98A]/10 text-[#55C98A] border border-[#55C98A]/20",
    icon: Layers3,
  },
  quiz: {
    label: "Quiz",
    badge: "bg-[#E8C65A]/10 text-[#E8C65A] border border-[#E8C65A]/20",
    icon: ClipboardCheck,
  },
  revision: {
    label: "Revision",
    badge: "bg-[#D4A0FF]/10 text-[#C792EA] border border-[#D4A0FF]/20",
    icon: Target,
  },
};

export default function PlannerPage() {
  const { user } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [exams, setExams] = useState<Exam[]>([]);
  const [tasks, setTasks] = useState<PlanTask[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [attempts, setAttempts] = useState<AssessmentAttempt[]>([]);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [outputs, setOutputs] = useState<StudyOutput[]>([]);
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [today, setToday] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [showAddExam, setShowAddExam] = useState(false);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [mock, setMock] = useState<MockState | null>(null);
  const mockDeadlineRef = useRef<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [formSubjectId, setFormSubjectId] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDate, setFormDate] = useState("");
  const [formMinutes, setFormMinutes] = useState(60);
  const [formError, setFormError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    const day = localDay();
    setToday(day);
    setSelectedDate((current) => current || day);
    setExams(getStoredExams());
    setTasks(getStoredPlanTasks());
    setSubjects(getStoredSubjects());
    setAttempts(getStoredQuizAttempts());
    const storedAssessments = getStoredAssessments();
    setQuestions(storedAssessments.flatMap((a) => getStoredQuizQuestions(a.id)));
    setOutputs(getStoredOutputs());
    setDecks(getStoredFlashcardDecks());
  }, []);

  useEffect(() => {
    refresh();
    setMounted(true);
    const events = [
      "comega_planner_updated",
      "comega_attempts_updated",
      "comega_subjects_updated",
      "comega_outputs_updated",
      "comega_flashcards_updated",
      "comega_data_initialized",
    ];
    events.forEach((name) => window.addEventListener(name, refresh));
    return () => events.forEach((name) => window.removeEventListener(name, refresh));
  }, [refresh]);

  // Cross-device sync: pull planner rows created on other devices, then
  // re-read local state (local writes already mirror back to Supabase).
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    void loadPlannerFromRemote().then(() => {
      if (!cancelled) refresh();
    });
    return () => { cancelled = true; };
  }, [user?.id, refresh]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const extraTopics = useCallback(
    (subjectId: string) => [
      ...outputs.filter((item) => item.subjectId === subjectId).map((item) => item.title),
      ...decks.filter((deck) => deck.subjectId === subjectId).flatMap((deck) => deck.cards.map((card) => card.topic)),
    ],
    [outputs, decks]
  );

  const readiness = useMemo(
    () =>
      subjects.map((subject) =>
        readinessForSubject(subject.id, subject.title, attempts, questions, extraTopics(subject.id))
      ),
    [subjects, attempts, questions, extraTopics]
  );

  const readinessBySubject = useMemo(
    () => new Map(readiness.map((item) => [item.subjectId, item])),
    [readiness]
  );

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(today || localDay(), i)), [today]);
  const selectedTasks = useMemo(() => tasksForDay(tasks, selectedDate), [tasks, selectedDate]);
  const doneCount = selectedTasks.filter((task) => task.done).length;
  const activeExam = exams.find((exam) => exam.id === activeExamId) || null;

  // The exam-focused block always targets the nearest upcoming exam and its
  // final revision days, so the last tasks can be executed directly.
  const upcomingExam = useMemo(() => {
    const future = exams.filter((exam) => daysBetween(today || localDay(), exam.date) >= 0);
    return (future.length ? future : exams).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
  }, [exams, today]);

  const examFocusTasks = useMemo(() => {
    if (!upcomingExam) return [];
    const finalDay = upcomingExam.date;
    const revisionDay = addDays(finalDay, -1);
    return tasks
      .filter((task) => task.examId === upcomingExam.id && (task.date === revisionDay || task.date === finalDay))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [tasks, upcomingExam]);

  const examFocusReadiness = useMemo(
    () => readiness.find((item) => item.subjectId === upcomingExam?.subjectId) || null,
    [readiness, upcomingExam]
  );

  const regenerate = useCallback(
    (exam: Exam) => {
      const subject = subjects.find((item) => item.id === exam.subjectId);
      const topics = topicScoresForSubject(exam.subjectId, attempts, questions, extraTopics(exam.subjectId));
      const plan = generatePlan({
        exam,
        topics,
        hasFlashcards: decks.some((deck) => deck.subjectId === exam.subjectId),
        today: localDay(),
        preserveCompleted: getStoredPlanTasks().filter((task) => task.examId === exam.id),
      });
      savePlanTasks([...getStoredPlanTasks().filter((task) => task.examId !== exam.id), ...plan]);
      setToast(subject ? `Plan updated for ${subject.title}` : "Plan updated");
    },
    [subjects, attempts, questions, extraTopics, decks]
  );

  useEffect(() => {
    if (!mounted || !attempts.length) return;
    const latest = attempts[0]?.completedAt;
    if (!latest) return;
    exams.forEach((exam) => regenerate(exam));
    // Only react to a new quiz result, not to plan edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempts[0]?.completedAt, mounted]);

  useEffect(() => {
    mockDeadlineRef.current = mock?.deadline ?? null;
  }, [mock?.deadline]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const deadline = mockDeadlineRef.current;
      if (deadline === null) return;
      setMock((current) => {
        if (!current) return null;
        const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        return { ...current, remaining };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const openAddExam = (exam?: Exam) => {
    setEditingExamId(exam?.id || null);
    setFormSubjectId(exam?.subjectId || subjects[0]?.id || "");
    setFormTitle(exam?.title || "");
    setFormDate(exam?.date || addDays(localDay(), 14));
    setFormMinutes(exam?.dailyMinutes || 60);
    setFormError(null);
    setShowAddExam(true);
  };

  const handleAddExam = () => {
    const subject = subjects.find((item) => item.id === formSubjectId);
    if (!subject) {
      setFormError("Choose a subject first.");
      return;
    }
    if (!formDate || daysBetween(localDay(), formDate) <= 0) {
      setFormError("Choose a date after today.");
      return;
    }
    const previous = exams.find((item) => item.id === editingExamId);
    const exam: Exam = {
      id: previous?.id || `exam-${Date.now()}`,
      subjectId: subject.id,
      title: formTitle.trim() || `${subject.title} exam`,
      date: formDate,
      dailyMinutes: Math.max(15, formMinutes || 60),
      createdAt: previous?.createdAt || new Date().toISOString(),
    };
    const topics = topicScoresForSubject(subject.id, attempts, questions, extraTopics(subject.id));
    const plan = generatePlan({
      exam,
      topics,
      hasFlashcards: decks.some((deck) => deck.subjectId === subject.id),
      today: localDay(),
      preserveCompleted: getStoredPlanTasks().filter((task) => task.examId === exam.id),
    });
    saveExam(exam);
    savePlanTasks([...getStoredPlanTasks().filter((task) => task.examId !== exam.id), ...plan]);
    setShowAddExam(false);
    setToast(previous ? "Exam updated — remaining tasks regenerated" : "Exam added and study plan generated");
  };

  const handleToggleTask = (task: PlanTask) => {
    setTaskDone(task.id, !task.done);
    if (!task.done) setToast("Task marked done");
  };

  const taskHref = (task: PlanTask, exam: Exam | undefined) => {
    const subjectId = exam?.subjectId || "";
    if (task.type === "flashcards") return `/flashcards?subjectId=${encodeURIComponent(subjectId)}`;
    if (task.type === "quiz") return `/assessment?subjectId=${encodeURIComponent(subjectId)}`;
    return `/tutor?topic=${encodeURIComponent(task.topic)}`;
  };

  const startMockTest = async (exam: Exam) => {
    const subject = subjects.find((item) => item.id === exam.subjectId);
    if (!subject) {
      setToast("Add the subject before starting a mock test");
      return;
    }
    // Source gate: mock tests are generated only from this subject's own
    // uploaded material — never from a generic question bank.
    const sourceDocs = getStoredDocuments(subject.id);
    if (!sourceDocs.some((doc) => isDocumentReadable(doc))) {
      setToast(`Upload study material for “${subject.title}” first — mock tests are generated from your files.`);
      return;
    }
    let aiQuestions: QuizQuestion[] | undefined;
    try {
      const subjectContext = buildSubjectContext(
        { id: subject.id, title: subject.title },
        sourceDocs
      ).payload;
      const response = await fetch("/api/assessment/generate", {
        method: "POST",
        headers: await getApiAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          subjectId: subject.id,
          subjectTitle: subject.title,
          difficulty: "medium",
          questionCount: 10,
          subjectContext,
        }),
      });
      const data = (await response.json().catch(() => null)) as { questions?: QuizQuestion[]; error?: string } | null;
      if (response.ok && data?.questions?.length) {
        aiQuestions = data.questions;
      } else {
        setToast(data?.error || "Could not generate a mock test from your material. Please try again.");
        return;
      }
    } catch (error) {
      console.warn("Mock test generation failed:", error);
      setToast("Couldn't reach the question generator. Please try again.");
      return;
    }
    const { assessment, questions: generated } = createAssessmentQuiz({
      subjectId: subject.id,
      subjectTitle: subject.title,
      difficulty: "medium",
      questionCount: 10,
      questions: aiQuestions,
    });
    setMock({
      examId: exam.id,
      assessmentId: assessment.id,
      questions: generated,
      answers: {},
      written: {},
      index: 0,
      deadline: Date.now() + 20 * 60 * 1000,
      remaining: 20 * 60,
    });
    setActiveExamId(null);
  };

  const submitMockTest = useCallback(() => {
    if (!mock) return;
    const exam = exams.find((item) => item.id === mock.examId);
    const subject = subjects.find((item) => item.id === exam?.subjectId);
    const scores = mock.questions.map((question, index) => {
      if (question.questionType === "long_form" || question.questionType === "short_answer" || question.questionType === "explain_it_back") {
        return evaluateExplainItBack({
          questionId: question.id,
          concept: question.topic,
          userExplanation: mock.written[index] ?? "",
          keyPoints: question.keyPoints,
          rationale: question.rationale || question.sampleAnswer,
        }).score;
      }
      return mock.answers[index] === question.answerKey ? 100 : 0;
    });
    const score = Math.round(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length));
    const topicTotals = new Map<string, { score: number; total: number }>();
    mock.questions.forEach((question, index) => {
      const entry = topicTotals.get(question.topic) || { score: 0, total: 0 };
      entry.score += scores[index];
      entry.total += 1;
      topicTotals.set(question.topic, entry);
    });
    const topicAccuracy = Object.fromEntries(
      [...topicTotals].map(([topic, entry]) => [topic, Math.round(entry.score / entry.total)])
    );
    const weakTopics = Object.keys(topicAccuracy).filter((topic) => topicAccuracy[topic] < 60);

    recordQuizAttempt({
      assessmentId: mock.assessmentId,
      userId: user?.id || "guest",
      responses: mock.answers,
      explainSubmissions: {},
      score,
      total: mock.questions.length,
      weakTopics,
      topicAccuracy,
      subjectId: subject?.id || exam?.subjectId || "",
      subjectTitle: subject?.title || "",
      feedbackSummary: score >= 80 ? "Strong subject mastery" : "Review recommended key concepts",
    });
    if (exam) regenerate(exam);
    setMock(null);
    setToast(`Mock test saved — ${score}%`);
  }, [mock, exams, subjects, user?.id, regenerate]);

  useEffect(() => {
    if (mock?.remaining === 0) submitMockTest();
  }, [mock, submitMockTest]);

  if (!mounted) {
    return (
      <PageTransition>
        <div className="app-page workspace-jet-page font-sans">
          <div className="h-12 rounded-[var(--radius-card-outer)] bg-white/[0.03] cm-skeleton" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-28 rounded-[var(--radius-card-outer)] bg-white/[0.03] cm-skeleton" />
            <div className="h-28 rounded-[var(--radius-card-outer)] bg-white/[0.03] cm-skeleton" />
            <div className="h-28 rounded-[var(--radius-card-outer)] bg-white/[0.03] cm-skeleton" />
          </div>
        </div>
      </PageTransition>
    );
  }

  const mockQuestion = mock?.questions[mock.index];
  const mockIsLong = mockQuestion?.questionType === "long_form" || mockQuestion?.questionType === "short_answer" || mockQuestion?.questionType === "explain_it_back";

  return (
    <PageTransition>
      <div className="app-page workspace-jet-page font-sans">
        {/* Header */}
        <div style={{ "--i": 0 } as React.CSSProperties} className="app-page-header cm-reveal">
          <div>
            <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#E5E5E5]">
              Planner
            </h1>
            <p className="text-[13px] text-[#A1A1AA] mt-1">
              Plan your study days and track exam readiness.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openAddExam()}
            disabled={subjects.length === 0}
            className="inline-flex h-11 items-center gap-1.5 px-4 rounded-[10px] bg-[#E5E5E5] hover:bg-white disabled:opacity-50 text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 active:scale-95 cm-glow cm-sheen"
          >
            <Plus className="w-4 h-4 text-[#121212]" /> Add exam
          </button>
        </div>

        {toast && (
          <div className="text-[12px] text-[#55C98A] bg-[#55C98A]/10 border border-[#55C98A]/20 px-3 py-2 rounded-[10px] cm-pop">
            {toast}
          </div>
        )}

        {/* Exam cards */}
        <div style={{ "--i": 1 } as React.CSSProperties} className="cm-reveal">
          <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
            Your exams
          </h2>
          {exams.length === 0 ? (
            <div className="app-empty-state bg-[var(--card-bg)] border border-dashed border-white/[0.08] text-[#9B9BAA] text-[13px] ui-card">
              <CalendarDays className="w-8 h-8 text-[#71717A] mx-auto cm-float" />
              <p>No exams yet. Add one to build a study plan.</p>
              <button
                type="button"
                onClick={() => openAddExam()}
                className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-white/[0.06] hover:bg-white/[0.1] text-[#E5E5E5] text-[12px] font-medium cm-glow cm-sheen"
              >
                <Plus className="w-3.5 h-3.5" /> Add exam
              </button>
            </div>
          ) : (
            <div className="grid gap-4 ui-content-grid">
              {exams.map((exam) => {
                const subject = subjects.find((item) => item.id === exam.subjectId);
                const daysLeft = daysBetween(localDay(), exam.date);
                const percent = readinessBySubject.get(exam.subjectId)?.percent ?? 0;
                const badge = readinessLabel(percent, daysLeft);
                const badgeClass =
                  badge === "On track"
                    ? "bg-[#55C98A]/10 text-[#55C98A] border-[#55C98A]/20"
                    : badge === "Exam soon"
                      ? "bg-[#E8C65A]/10 text-[#E8C65A] border-[#E8C65A]/20"
                      : "bg-[#E05252]/10 text-[#E05252] border-[#E05252]/20";
                return (
                  <article
                    key={exam.id}
                    className="p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] hover:border-white/[0.18] transition-all duration-200 flex flex-col justify-between space-y-3 shadow-sm cm-card cm-spot ui-card"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] uppercase tracking-wider text-[#579BFF] font-medium truncate">
                          {subject?.title || "Subject"}
                        </p>
                        <h3 className="text-[15px] font-semibold text-[#E5E5E5] truncate mt-1">{exam.title}</h3>
                      </div>
                      <span className={`text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[6px] border shrink-0 cm-pop ${badgeClass}`}>
                        {badge}
                      </span>
                    </div>
                    <div className="flex items-end justify-between">
                      <div>
                        <div className="text-[32px] font-semibold leading-none text-[#E5E5E5] tabular-nums cm-num">
                          {Math.max(0, daysLeft)}
                        </div>
                        <div className="text-[11px] text-[#A1A1AA] mt-1">days left</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveExamId(exam.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-white/[0.06] hover:bg-white/[0.1] text-[#E5E5E5] text-[12px] font-medium cm-glow cm-sheen"
                      >
                        Start Exam Mode <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
                        <span>Readiness</span>
                        <span className="tabular-nums">{percent}%</span>
                      </div>
                      <div className="w-full bg-[#181818] h-1.5 rounded-full overflow-hidden border border-white/[0.06]">
                        <div className="h-full bg-[#579BFF] rounded-full transition-all duration-300 cm-grow" style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openAddExam(exam)}
                        className="text-[11px] text-[#579BFF] hover:underline transition-colors w-fit"
                      >
                        Edit exam
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteExam(exam.id)}
                        className="text-[11px] text-[#71717A] hover:text-[#E5E5E5] transition-colors w-fit"
                      >
                        Remove exam
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Today's plan */}
        <div style={{ "--i": 2 } as React.CSSProperties} className="cm-reveal">
          <div className="p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm space-y-4 ui-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#E5E5E5]">{formatDay(selectedDate || localDay())}</h2>
                <p className="text-[12px] text-[#A1A1AA] mt-0.5">
                  {minutesForDay(tasks, selectedDate)} minutes planned
                </p>
              </div>
              <span className="text-[11px] text-[#A1A1AA] tabular-nums cm-pop">
                {doneCount} of {selectedTasks.length} done
              </span>
            </div>
            <div className="w-full bg-[#181818] h-1.5 rounded-full overflow-hidden border border-white/[0.06]">
              <div
                className="h-full bg-[#55C98A] rounded-full transition-all duration-300 cm-grow"
                style={{ width: `${selectedTasks.length ? (doneCount / selectedTasks.length) * 100 : 0}%` }}
              />
            </div>
            {selectedTasks.length === 0 ? (
              <div className="app-empty-state text-[#71717A] text-[13px]">
                <Check className="w-6 h-6 text-[#71717A] mx-auto cm-float" />
                <p>No tasks for this day. Add an exam to generate a plan.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {selectedTasks.map((task) => {
                  const exam = exams.find((item) => item.id === task.examId);
                  const meta = TYPE_META[task.type];
                  const Icon = meta.icon;
                  const isMissed = !task.done && daysBetween(task.date, localDay()) > 0;
                  return (
                    <div
                      key={task.id}
                      className={`flex items-center gap-3 p-3 rounded-[10px] border border-white/[0.06] bg-[var(--card-surface)] ${task.done ? "opacity-60" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleTask(task)}
                        aria-label={task.done ? "Mark task incomplete" : "Mark task done"}
                        aria-pressed={task.done}
                        className="w-10 h-10 sm:w-6 sm:h-6 shrink-0 rounded-[6px] border border-white/20 flex items-center justify-center text-[#0a0a0a] cm-card"
                        style={{ background: task.done ? "#55C98A" : "transparent" }}
                      >
                        {task.done && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <span className={`text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[6px] shrink-0 ${meta.badge}`}>
                        {meta.label}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-[13px] text-[#E5E5E5] truncate ${task.done ? "line-through" : ""}`}>
                          {task.topic}
                        </p>
                        <p className="text-[11px] text-[#71717A] flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3" /> {task.minutes} min
                          {exam && <span className="ml-1 truncate">· {exam.title}</span>}
                          {isMissed && <span className="text-[#E05252] ml-1">Missed</span>}
                        </p>
                      </div>
                      {isMissed && (
                        <button
                          type="button"
                          onClick={() => rescheduleTaskToToday(task.id)}
                          className="text-[11px] text-[#579BFF] hover:underline shrink-0"
                        >
                          Reschedule to today
                        </button>
                      )}
                      <Icon className="w-3.5 h-3.5 text-[#71717A] shrink-0" aria-hidden="true" />
                      {task.topic === "Mock Test" && exam ? (
                        <button
                          type="button"
                          onClick={() => startMockTest(exam)}
                          aria-label={`Start mock test for ${exam.title}`}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-[#579BFF]/25 bg-[#579BFF]/10 px-2.5 text-[11px] font-semibold text-[#8FC0FF] transition-colors hover:bg-[#579BFF]/20"
                        >
                          <Play className="h-3 w-3" /> Start
                        </button>
                      ) : (
                        <Link
                          href={taskHref(task, exam)}
                          aria-label={`Open ${meta.label} for ${task.topic}`}
                          className="w-8 h-8 shrink-0 rounded-[8px] flex items-center justify-center text-[#A1A1AA] hover:text-white hover:bg-white/[0.06] cm-glow"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Exam focus — final revision tasks, ready to execute */}
        {upcomingExam && (
          <div style={{ "--i": 3 } as React.CSSProperties} className="cm-reveal space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
                Before the exam
              </h2>
              <span className="text-[11px] tabular-nums text-[#E8C65A]">
                {daysBetween(today || localDay(), upcomingExam.date)} days left
              </span>
            </div>
            <div className="p-4 sm:p-5 rounded-[var(--radius-card-outer)] border border-[#E8C65A]/20 bg-gradient-to-br from-[#E8C65A]/[0.08] to-transparent space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-[#E5E5E5] truncate">{upcomingExam.title}</h3>
                  <p className="text-[12px] text-[#A1A1AA] mt-0.5">
                    Exam on {formatDay(upcomingExam.date)} · final revision and mock test
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {examFocusReadiness && (
                    <span className="rounded-[7px] border border-white/[0.09] bg-[var(--card-surface)] px-2.5 py-1 text-[11px] text-[#C4C4CA]">
                      {examFocusReadiness.percent}% ready
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => startMockTest(upcomingExam)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[9px] bg-[#E5E5E5] px-3 text-[12px] font-semibold text-[#121212] transition-colors hover:bg-white active:scale-[0.98]"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Start mock test
                  </button>
                </div>
              </div>

              {examFocusTasks.length === 0 ? (
                <p className="text-[12px] text-[#8E8E9E]">
                  No final revision tasks yet. Generate a plan for this exam to add them.
                </p>
              ) : (
                <div className="space-y-2">
                  {examFocusTasks.map((task) => {
                    const meta = TYPE_META[task.type];
                    const Icon = meta.icon;
                    const isMock = task.topic === "Mock Test" || task.type === "quiz";
                    return (
                      <div
                        key={task.id}
                        className={`flex items-center gap-3 rounded-[10px] border border-white/[0.07] bg-[var(--card-surface)] p-2.5 ${task.done ? "opacity-60" : ""}`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleTask(task)}
                          aria-label={task.done ? "Mark task incomplete" : "Mark task done"}
                          aria-pressed={task.done}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-[6px] border border-white/20 text-[#0a0a0a] cm-card"
                          style={{ background: task.done ? "#55C98A" : "transparent" }}
                        >
                          {task.done && <Check className="h-3.5 w-3.5" />}
                        </button>
                        <Icon className="h-4 w-4 shrink-0 text-[#8E8E9E]" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className={`truncate text-[12.5px] text-[#E5E5E5] ${task.done ? "line-through" : ""}`}>
                            {task.topic}
                          </p>
                          <p className="text-[10.5px] text-[#71717A]">
                            {formatDay(task.date)} · {task.minutes} min · {meta.label}
                          </p>
                        </div>
                        {isMock ? (
                          <button
                            type="button"
                            onClick={() => startMockTest(upcomingExam)}
                            className="shrink-0 rounded-[8px] border border-[#579BFF]/25 bg-[#579BFF]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#8FC0FF] transition-colors hover:bg-[#579BFF]/20"
                          >
                            Start
                          </button>
                        ) : (
                          <Link
                            href={taskHref(task, upcomingExam)}
                            aria-label={`Open ${task.topic}`}
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Week view */}
        <div style={{ "--i": 4 } as React.CSSProperties} className="cm-reveal">
          <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
            This week
          </h2>
          <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar">
            {weekDays.map((day) => {
              const dayTasks = tasksForDay(tasks, day);
              const done = dayTasks.filter((task) => task.done).length;
              const isSelected = day === selectedDate;
              const isExamDay = exams.some((exam) => exam.date === day);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDate(day)}
                  aria-pressed={isSelected}
                  className={`min-w-[110px] flex-1 text-left p-3 rounded-[12px] border transition-colors cm-card ${
                    isSelected ? "border-[#579BFF]/40 bg-[#579BFF]/10" : "border-white/[0.08] bg-[var(--card-surface)] hover:bg-[var(--card-surface)]"
                  } ${isExamDay ? "ring-1 ring-[#E8C65A]/40" : ""}`}
                >
                  <div className="text-[11px] text-[#A1A1AA]">{formatDay(day)}</div>
                  <div className="text-[13px] font-medium text-[#E5E5E5] mt-1 tabular-nums">
                    {dayTasks.length} tasks
                  </div>
                  <div className="text-[11px] text-[#71717A] mt-0.5">{done}/{dayTasks.length} done</div>
                  <div className="w-full bg-[#181818] h-1 rounded-full overflow-hidden mt-2">
                    <div
                      className="h-full bg-[#55C98A] rounded-full cm-grow"
                      style={{ width: `${dayTasks.length ? (done / dayTasks.length) * 100 : 0}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Subject readiness */}
        <div style={{ "--i": 5 } as React.CSSProperties} className="cm-reveal">
          <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
            Subject readiness
          </h2>
          {readiness.length === 0 ? (
            <div className="app-empty-state bg-[var(--card-bg)] border border-white/[0.06] text-[#9B9BAA] text-[13px] ui-card">
              <Target className="w-6 h-6 text-[#71717A] mx-auto cm-float" />
              <p>Add subjects and take a quiz to see readiness.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 ui-content-grid">
              {readiness.map((item) => (
                <article
                  key={item.subjectId}
                  className="p-4 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm space-y-3 cm-card ui-card"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-[14px] font-medium text-[#E5E5E5] truncate">{item.subjectTitle}</h3>
                    <span className="text-[20px] font-semibold text-[#E5E5E5] tabular-nums cm-num">{item.percent}%</span>
                  </div>
                  <div className="w-full bg-[#181818] h-1.5 rounded-full overflow-hidden border border-white/[0.06]">
                    <div className="h-full bg-[#579BFF] rounded-full transition-all duration-300 cm-grow" style={{ width: `${item.percent}%` }} />
                  </div>
                  <p className="text-[12px] text-[#A1A1AA] truncate">
                    Weakest topic: {item.weakestTopic || "No topics yet"}
                  </p>
                  <Link
                    href={`/assessment?subjectId=${encodeURIComponent(item.subjectId)}`}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#579BFF] hover:underline"
                  >
                    Practice weak topic <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Add exam modal */}
      {showAddExam && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-exam-title"
          onClick={() => setShowAddExam(false)}
        >
          <div
            className="relative w-full max-w-md max-h-[90vh] bg-[var(--card-surface)] border border-white/[0.12] rounded-[var(--radius-card-outer)] overflow-hidden flex flex-col shadow-2xl animate-modal-in"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-white/[0.08]">
              <h2 id="add-exam-title" className="text-[15px] font-semibold text-[#E5E5E5]">
                {editingExamId ? "Edit exam" : "Add exam"}
              </h2>
              <button type="button" onClick={() => setShowAddExam(false)} aria-label="Close" className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#A1A1AA] hover:text-white hover:bg-white/[0.06]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-medium text-[#A1A1AA]">Subject</span>
                <select
                  value={formSubjectId}
                  onChange={(event) => setFormSubjectId(event.target.value)}
                  className="w-full h-11 px-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.08] text-[13px] text-[#E5E5E5] focus:outline-none focus:border-white/25"
                >
                  {subjects.map((subject) => (
                    <option key={subject.id} value={subject.id}>{subject.title}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-medium text-[#A1A1AA]">Exam title</span>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(event) => setFormTitle(event.target.value)}
                  placeholder="Final exam"
                  className="w-full h-11 px-3 rounded-[10px] bg-[#141414] border border-white/[0.08] text-[13px] text-[#E5E5E5] placeholder:text-[#71717A] focus:outline-none focus:border-white/25"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-[12px] font-medium text-[#A1A1AA]">Date</span>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(event) => setFormDate(event.target.value)}
                    className="w-full h-11 px-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.08] text-[13px] text-[#E5E5E5] focus:outline-none focus:border-white/25"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-[12px] font-medium text-[#A1A1AA]">Minutes / day</span>
                  <input
                    type="number"
                    min={15}
                    max={480}
                    value={formMinutes}
                    onChange={(event) => setFormMinutes(Number(event.target.value))}
                    className="w-full h-11 px-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.08] text-[13px] text-[#E5E5E5] focus:outline-none focus:border-white/25"
                  />
                </label>
              </div>
              {formError && (
                <p className="text-[12px] text-[#E05252] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" /> {formError}
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 p-4 border-t border-white/[0.08]">
              <button type="button" onClick={() => setShowAddExam(false)} className="px-3.5 py-2 rounded-[10px] text-[13px] text-[#A1A1AA] hover:text-white">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddExam}
                className="px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium cm-glow cm-sheen"
              >
                {editingExamId ? "Save changes" : "Generate plan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exam mode modal */}
      {activeExam && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-mode-title"
          onClick={() => setActiveExamId(null)}
        >
          <div
            className="relative w-full max-w-lg max-h-[90vh] bg-[var(--card-surface)] border border-white/[0.12] rounded-[var(--radius-card-outer)] overflow-hidden flex flex-col shadow-2xl animate-modal-in"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-white/[0.08]">
              <div>
                <h2 id="exam-mode-title" className="text-[15px] font-semibold text-[#E5E5E5]">Exam Mode</h2>
                <p className="text-[12px] text-[#A1A1AA] mt-0.5">{activeExam.title}</p>
              </div>
              <button type="button" onClick={() => setActiveExamId(null)} aria-label="Close" className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#A1A1AA] hover:text-white hover:bg-white/[0.06]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.06]">
                  <div className="text-[11px] text-[#A1A1AA]">Countdown</div>
                  <div className="text-[20px] font-semibold text-[#E5E5E5] tabular-nums cm-num">
                    {Math.max(0, daysBetween(localDay(), activeExam.date))}d
                  </div>
                </div>
                <div className="p-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.06]">
                  <div className="text-[11px] text-[#A1A1AA]">Readiness</div>
                  <div className="text-[20px] font-semibold text-[#E5E5E5] tabular-nums cm-num">
                    {readinessBySubject.get(activeExam.subjectId)?.percent ?? 0}%
                  </div>
                </div>
                <div className="p-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.06]">
                  <div className="text-[11px] text-[#A1A1AA]">Tasks left</div>
                  <div className="text-[20px] font-semibold text-[#E5E5E5] tabular-nums cm-num">
                    {tasks.filter((task) => task.examId === activeExam.id && !task.done).length}
                  </div>
                </div>
              </div>
              <div>
                <h3 className="text-[12px] font-medium text-[#A1A1AA]">Weak topics</h3>
                <div className="flex flex-wrap gap-2 mt-2">
                  {(readinessBySubject.get(activeExam.subjectId)?.percent ?? 100) < 100
                    ? topicScoresForSubject(activeExam.subjectId, attempts, questions, extraTopics(activeExam.subjectId))
                        .filter((topic) => topic.score < 60)
                        .slice(0, 4)
                        .map((topic) => (
                          <span key={topic.topic} className="text-[11px] px-2 py-1 rounded-[6px] bg-[#E05252]/10 text-[#E05252] border border-[#E05252]/20">
                            {topic.topic}
                          </span>
                        ))
                    : <span className="text-[12px] text-[#71717A]">No weak topics recorded yet.</span>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void startMockTest(activeExam)}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium cm-glow cm-sheen"
              >
                <Play className="w-4 h-4 text-[#121212]" /> Start mock test (10 questions, 20 min)
              </button>
              <button
                type="button"
                onClick={() => { regenerate(activeExam); setActiveExamId(null); }}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-[10px] border border-white/[0.08] text-[#E5E5E5] text-[13px] hover:bg-white/[0.05] cm-glow"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Regenerate remaining plan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mock test modal */}
      {mock && mockQuestion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mock-title"
        >
          <div className="relative w-full max-w-xl max-h-[90vh] bg-[var(--card-surface)] border border-white/[0.12] rounded-[var(--radius-card-outer)] overflow-hidden flex flex-col shadow-2xl animate-modal-in">
            <div className="flex items-center justify-between p-4 border-b border-white/[0.08]">
              <div>
                <h2 id="mock-title" className="text-[15px] font-semibold text-[#E5E5E5]">Mock test</h2>
                <p className="text-[12px] text-[#A1A1AA] mt-0.5 tabular-nums">
                  Question {mock.index + 1} of {mock.questions.length}
                </p>
              </div>
              <div className="text-[13px] text-[#E5E5E5] tabular-nums cm-num flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#A1A1AA]" />
                {String(Math.floor(mock.remaining / 60)).padStart(2, "0")}:{String(mock.remaining % 60).padStart(2, "0")}
              </div>
            </div>
            <div className="p-4 space-y-4 overflow-y-auto">
              <p className="text-[11px] uppercase tracking-wider text-[#579BFF] font-medium">{mockQuestion.topic}</p>
              <h3 className="text-[15px] font-medium text-[#E5E5E5] leading-relaxed">{mockQuestion.prompt}</h3>
              {mockIsLong ? (
                <textarea
                  rows={6}
                  value={mock.written[mock.index] ?? ""}
                  onChange={(event) => setMock((current) => current ? {
                    ...current,
                    written: { ...current.written, [current.index]: event.target.value },
                  } : null)}
                  placeholder="Explain your answer..."
                  className="w-full p-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.08] text-[13px] text-[#E5E5E5] placeholder:text-[#71717A] focus:outline-none focus:border-white/25 resize-y"
                />
              ) : (
                <div className="space-y-2">
                  {mockQuestion.choices.map((choice, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setMock((current) => current ? {
                        ...current,
                        answers: { ...current.answers, [current.index]: idx },
                      } : null)}
                      className={`w-full p-3 rounded-[10px] border text-left text-[13px] cm-card cm-spot ${
                        mock.answers[mock.index] === idx
                          ? "bg-[var(--card-surface)] border-white/25 text-white"
                          : "bg-[var(--card-surface)] border-white/[0.08] text-[#D1D5DB]"
                      }`}
                    >
                      <span className="font-medium mr-2">{String.fromCharCode(65 + idx)}.</span>{choice}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between p-4 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setMock(null)}
                className="text-[13px] text-[#A1A1AA] hover:text-white"
              >
                Exit test
              </button>
              <button
                type="button"
                disabled={mockIsLong ? (mock.written[mock.index] ?? "").trim().length < 15 : mock.answers[mock.index] === undefined}
                onClick={() => {
                  if (mock.index < mock.questions.length - 1) {
                    setMock((current) => current ? { ...current, index: current.index + 1 } : null);
                  } else submitMockTest();
                }}
                className="px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white disabled:opacity-40 text-[#121212] text-[13px] font-medium cm-glow cm-sheen"
              >
                {mock.index === mock.questions.length - 1 ? "Submit test" : "Next question"}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageTransition>
  );
}
