"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bookmark, Plus } from "lucide-react";
import { Subject, Assessment, AssessmentAttempt } from "@/types";
import type { QuizQuestion } from "@/types/assessment";
import { getStoredSubjects, getStoredDocuments } from "@/lib/subject-store";
import { buildSubjectContext } from "@/lib/library/subject-context";
import {
  getStoredAssessments,
  getStoredOutputs,
  getStoredQuizAttempts,
  getStoredQuizQuestions,
} from "@/lib/starter-data";
import { computeLearningInsights } from "@/lib/cpie/learning-insights";
import { resolveSubjectColor } from "@/lib/ui/subject-color";
import type { StudyDocument } from "@/types/subject";
import { createAssessmentQuiz } from "@/lib/assessment/assessment-service";
import { PageTransition } from "@/components/layout/page-transition";
import { useAuth } from "@/components/auth/auth-provider";
import { publishAssessmentEvent } from "@/lib/cpie/assessment-events-client";
import { isTemporaryDashboardEnabled, TEMPORARY_DASHBOARD_USER_ID } from "@/lib/services/temporary-dashboard";
import { getEffectiveResponseLanguage } from "@/lib/settings";
import { getApiAuthHeaders } from "@/lib/api-auth-client";

type QuizFilter = "all" | "r" | "c";

export default function AssessmentLandingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [attempts, setAttempts] = useState<AssessmentAttempt[]>([]);
  const [ready, setReady] = useState(false);

  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedDifficulty, setSelectedDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(5);
  const [isGenerating, setIsGenerating] = useState(false);
  const [filter, setFilter] = useState<QuizFilter>("all");
  const [search, setSearch] = useState("");

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0] || null;

  const handleStartQuiz = async () => {
    if (!activeSubject || isGenerating) return;
    setIsGenerating(true);
    let generatedQuestions: QuizQuestion[] | undefined;

    try {
      const documents = getStoredDocuments(activeSubject.id);
      const tutorNotes: StudyDocument[] = getStoredOutputs(activeSubject.id)
        .filter((note) => note.content?.trim())
        .map((note) => ({
          id: note.id,
          subjectId: note.subjectId,
          storageKey: `tutor-note-${note.id}`,
          filename: `AI Tutor note: ${note.title}`,
          mimeType: "text/plain",
          fileSize: note.content.length,
          status: "ready" as const,
          createdAt: note.createdAt,
          content: note.content,
        }));
      const subjectContext = buildSubjectContext(
        { id: activeSubject.id, title: activeSubject.title },
        [...documents, ...tutorNotes]
      ).payload;

      // CPIE insights: feed weak topics from real assessment results back into
      // question generation, so the quiz targets what the student needs most.
      const insights = computeLearningInsights({
        attempts: getStoredQuizAttempts(),
        questionsMap: (assessmentId) => getStoredQuizQuestions(assessmentId),
        subjects: subjects.map((subject) => ({ id: subject.id, title: subject.title })),
      });
      const targetTopics = insights.weaknesses
        .filter((weakness) => weakness.subjectId === activeSubject.id)
        .slice(0, 5)
        .map((weakness) => weakness.topic);
      const response = await fetch("/api/assessment/generate", {
        method: "POST",
        headers: await getApiAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          subjectId: activeSubject.id,
          subjectTitle: activeSubject.title,
          difficulty: selectedDifficulty,
          questionCount,
          subjectContext,
          targetTopics,
          responseLanguage: getEffectiveResponseLanguage(),
        }),
      });
      if (response.ok) {
        const data = (await response.json()) as { questions?: QuizQuestion[] };
        if (data.questions?.length) generatedQuestions = data.questions;
      }
    } catch (error) {
      console.warn("AI question generation failed, using local question bank:", error);
    } finally {
      setIsGenerating(false);
    }

    // The built-in bank is a real fallback, but it is not subject-specific AI
    // output. Flag it in the URL so the quiz page can say so instead of
    // presenting generic questions as if they were generated from the notes.
    const usedFallback = !generatedQuestions?.length;
    const { assessment } = createAssessmentQuiz({
      subjectId: activeSubject.id,
      subjectTitle: activeSubject.title,
      difficulty: selectedDifficulty,
      questionCount,
      questions: generatedQuestions,
    });

    if (user?.id || isTemporaryDashboardEnabled) {
      const eventUserId = user?.id || TEMPORARY_DASHBOARD_USER_ID;
      void publishAssessmentEvent({
        userId: eventUserId,
        type: "assessment_created",
        subjectId: activeSubject.id,
        assessmentId: assessment.id,
        idempotencyKey: `assessment-created:${eventUserId}:${activeSubject.id}:${assessment.id}`,
        metadata: {
          subjectTitle: activeSubject.title,
          syllabusCode: activeSubject.code ?? "",
          difficulty: selectedDifficulty,
          questionCount,
          source: "current-starter-assessment",
        },
      });
    }

    router.push(
      `/assessment/${assessment.id}?subjectId=${encodeURIComponent(activeSubject.id)}&difficulty=${selectedDifficulty}&count=${questionCount}${usedFallback ? "&source=bank" : ""}`
    );
  };

  useEffect(() => {
    const handleUpdate = () => {
      const storedSubjects = getStoredSubjects();
      setSubjects(storedSubjects);
      setSelectedSubjectId((current) => current || storedSubjects[0]?.id || "");
      setAssessments(getStoredAssessments());
      setAttempts(getStoredQuizAttempts());
      setReady(true);
    };
    handleUpdate();
    window.addEventListener("comega_attempts_updated", handleUpdate);
    window.addEventListener("comega_subjects_updated", handleUpdate);
    window.addEventListener("comega_data_initialized", handleUpdate);
    return () => {
      window.removeEventListener("comega_attempts_updated", handleUpdate);
      window.removeEventListener("comega_subjects_updated", handleUpdate);
      window.removeEventListener("comega_data_initialized", handleUpdate);
    };
  }, []);

  const questionsByAssessment = useMemo(
    () => new Map(assessments.map((quiz) => [quiz.id, getStoredQuizQuestions(quiz.id)])),
    [assessments]
  );

  const latestAttempts = useMemo(() => {
    const map = new Map<string, AssessmentAttempt>();
    [...attempts]
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
      .forEach((attempt) => {
        if (!map.has(attempt.assessmentId)) map.set(attempt.assessmentId, attempt);
      });
    return map;
  }, [attempts]);

  const completedQuizzes = assessments.filter((quiz) => latestAttempts.has(quiz.id));
  const completedCount = completedQuizzes.length;
  const readyCount = assessments.length - completedCount;
  const averageScore = completedCount
    ? Math.round(completedQuizzes.reduce((sum, quiz) => sum + (latestAttempts.get(quiz.id)?.score ?? 0), 0) / completedCount)
    : 0;

  const insights = useMemo(
    () =>
      computeLearningInsights({
        attempts,
        questionsMap: (assessmentId) => getStoredQuizQuestions(assessmentId),
        subjects: subjects.map((subject) => ({ id: subject.id, title: subject.title })),
      }),
    [attempts, subjects]
  );

  const recommendation = (() => {
    const weakest = [...insights.weaknesses].sort((a, b) => a.accuracyRate - b.accuracyRate)[0];
    if (weakest) {
      return {
        topic: weakest.topic,
        subjectId: weakest.subjectId,
        subjectTitle: weakest.subjectTitle || subjects.find((s) => s.id === weakest.subjectId)?.title || "Subject",
        score: weakest.accuracyRate,
      };
    }
    for (const quiz of assessments) {
      const topic = questionsByAssessment.get(quiz.id)?.[0]?.topic;
      if (topic) {
        return {
          topic,
          subjectId: quiz.subjectId,
          subjectTitle: subjects.find((s) => s.id === quiz.subjectId)?.title || "Subject",
          score: 0,
        };
      }
    }
    return null;
  })();

  const duplicateTitles = useMemo(() => {
    const counts = new Map<string, number>();
    assessments.forEach((quiz) => counts.set(quiz.title, (counts.get(quiz.title) || 0) + 1));
    return new Set([...counts].filter(([, count]) => count > 1).map(([title]) => title));
  }, [assessments]);

  const filteredQuizzes = useMemo(() => {
    const term = search.trim().toLowerCase();
    return assessments.filter((quiz) => {
      if (filter === "r" && latestAttempts.has(quiz.id)) return false;
      if (filter === "c" && !latestAttempts.has(quiz.id)) return false;
      if (!term) return true;
      const topic = questionsByAssessment.get(quiz.id)?.[0]?.topic || quiz.configuration.targetTopics?.[0] || "";
      const subjectTitle = subjects.find((s) => s.id === quiz.subjectId)?.title || "";
      return `${quiz.title} ${topic} ${subjectTitle}`.toLowerCase().includes(term);
    });
  }, [assessments, filter, search, latestAttempts, questionsByAssessment, subjects]);

  const difficultyIndex = ["easy", "medium", "hard"].indexOf(selectedDifficulty);
  const countIndex = [5, 10, 15].indexOf(questionCount);
  const estimatedMinutes = Math.round(questionCount * 1.2);
  const ringColor = (score: number) => (score >= 70 ? "#34d399" : "#fb923c");

  return (
    <PageTransition>
      <div className="app-page assessment-page-layout workspace-jet-page font-sans">
        {!ready ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-14 rounded-[14px] bg-white/[0.03] cm-skeleton" />
            <div className="grid lg:grid-cols-[1.6fr_1fr] gap-4">
              <div className="h-80 rounded-[14px] bg-white/[0.03] cm-skeleton" />
              <div className="h-80 rounded-[14px] bg-white/[0.03] cm-skeleton" />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="h-56 rounded-[14px] bg-white/[0.03] cm-skeleton" />
              <div className="h-56 rounded-[14px] bg-white/[0.03] cm-skeleton" />
            </div>
          </div>
        ) : (
          <>
            {/* Header with real stats */}
            <div style={{ "--i": 0 } as React.CSSProperties} className="app-page-header assess-head col-span-12 cm-reveal">
              <div>
                <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#E5E5E5]">
                  Skill Assessment
                </h1>
                <p className="text-[13px] text-[#A1A1AA] mt-1">
                  Practice with purpose and see where to focus next.
                </p>
              </div>
              <div className="assess-stats">
                <div className="assess-stat"><span>Completed</span><b className="cm-num">{completedCount}</b></div>
                <div className="assess-stat"><span>Avg score</span><b className="cm-num">{averageScore}%</b></div>
                <div className="assess-stat"><span>Ready</span><b className="cm-num">{readyCount}</b></div>
              </div>
            </div>

            {/* Create (left, sticky on desktop) + Quizzes (right) */}
            <div className="assess-create-col col-span-12 min-[1200px]:col-span-4">
              <div
                style={{ "--i": 1 } as React.CSSProperties}
                className="assess-card cm-card cm-reveal cm-spot"
              >
                <p className="assess-eyebrow">CREATE A PRACTICE QUIZ</p>
                <h3 className="assess-title">What do you want to practice?</h3>

                {subjects.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-3 text-center animate-fade-in">
                    <Bookmark className="w-7 h-7 text-[#71717A] mb-2 opacity-75 cm-float" />
                    <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#E5E5E5] mb-1">
                      No subjects yet
                    </h2>
                    <p className="text-[13px] text-[#A1A1AA] max-w-[400px] mx-auto mb-3 font-normal leading-relaxed">
                      Create your first subject to generate AI practice quizzes, choose difficulty levels, and get instant explanations.
                    </p>
                    <Link href="/library" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 active:scale-95 cm-glow cm-sheen">
                      <Plus className="w-3.5 h-3.5 text-[#121212]" />
                      Add Subject
                    </Link>
                  </div>
                ) : (
                  <div className="assess-chips">
                    {subjects.map((subject) => {
                      const isSelected = subject.id === activeSubject?.id;
                      const color = resolveSubjectColor(subject.id, subject.title, subject.color);
                      return (
                        <button
                          key={subject.id}
                          type="button"
                          onClick={() => setSelectedSubjectId(subject.id)}
                          aria-pressed={isSelected}
                          className={`assess-chip cm-card cm-spot ${isSelected ? "on" : ""}`}
                        >
                          <span className="assess-dot" style={{ "--assess-color": color } as React.CSSProperties} />
                          {subject.title}
                        </button>
                      );
                    })}
                    <Link href="/library" className="assess-chip add">+ Add subject</Link>
                  </div>
                )}

                <div className="assess-two">
                  <div>
                    <span className="text-[12px] font-medium text-[#A1A1AA]">Difficulty</span>
                    <div className="assess-seg" role="group" aria-label="Quiz difficulty">
                      <span className="assess-seg-pill" style={{ transform: `translateX(${difficultyIndex * 100}%)` }} />
                      {(["easy", "medium", "hard"] as const).map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selectedDifficulty === value}
                          onClick={() => setSelectedDifficulty(value)}
                          className={selectedDifficulty === value ? "on" : ""}
                        >
                          {value.charAt(0).toUpperCase() + value.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-[12px] font-medium text-[#A1A1AA]">Questions</span>
                    <div className="assess-seg" role="group" aria-label="Question count">
                      <span className="assess-seg-pill" style={{ transform: `translateX(${countIndex * 100}%)` }} />
                      {([5, 10, 15] as const).map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={questionCount === value}
                          onClick={() => setQuestionCount(value)}
                          className={questionCount === value ? "on" : ""}
                        >
                          {value} Qs
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="assess-summary">
                  {activeSubject ? activeSubject.title : "Pick a subject"} · {questionCount} questions · {selectedDifficulty.charAt(0).toUpperCase() + selectedDifficulty.slice(1)} · about {estimatedMinutes} min
                </div>

                <button
                  type="button"
                  onClick={handleStartQuiz}
                  disabled={!activeSubject || isGenerating}
                  className="assess-cta cm-glow"
                >
                  {isGenerating ? "Generating questions from your notes..." : "Start quiz"}
                </button>
                <p className="assess-hint">
                  Questions come from your notes. You get an explanation for every answer after you submit.
                </p>
              </div>

              </div>
              <div className="col-span-12 min-w-0 min-[1200px]:col-span-8">
                <h2 className="assess-title">Your quizzes</h2>

            {subjects.length > 0 && (
              <div style={{ "--i": 3 } as React.CSSProperties} className="assess-qhead cm-reveal">
                <div className="assess-tabs" role="group" aria-label="Filter quizzes">
                  {([
                    { id: "all" as const, label: "All", count: assessments.length },
                    { id: "r" as const, label: "Ready", count: readyCount },
                    { id: "c" as const, label: "Completed", count: completedCount },
                  ]).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={filter === tab.id}
                      onClick={() => setFilter(tab.id)}
                      className={filter === tab.id ? "on" : ""}
                    >
                      {tab.label}<em>{tab.count}</em>
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search quizzes…"
                  aria-label="Search quizzes"
                  className="assess-search"
                />
              </div>
            )}

            {filteredQuizzes.length === 0 ? (
              <div className="assess-empty">
                No quizzes match. Try another filter or create a practice quiz above.
              </div>
            ) : (
              <div className="assess-grid">
                {filteredQuizzes.map((quiz, index) => {
                  const latest = latestAttempts.get(quiz.id);
                  const done = Boolean(latest);
                  const attemptCount = attempts.filter((attempt) => attempt.assessmentId === quiz.id).length;
                  const subject = subjects.find((s) => s.id === quiz.subjectId);
                  const subjectTitle = subject?.title || "Subject";
                  const subjectColor = subject ? resolveSubjectColor(subject.id, subject.title, subject.color) : "#5b8cff";
                  const topic = questionsByAssessment.get(quiz.id)?.[0]?.topic || quiz.configuration.targetTopics?.[0] || "—";
                  const title = duplicateTitles.has(quiz.title) ? `${quiz.title} · Attempt ${attemptCount || 1}` : quiz.title;
                  const dateLabel = latest
                    ? new Date(latest.completedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
                    : `Attempt ${attemptCount + 1}`;

                  return (
                    <Link
                      key={quiz.id}
                      href={`/assessment/${quiz.id}`}
                      style={{ "--i": index } as React.CSSProperties}
                      className="assess-card assess-q cm-card cm-spot cm-reveal"
                    >
                      <div className="assess-row">
                        <span className={`assess-badge cm-pop ${done ? "c" : "r"}`}>{done ? "Completed" : "Ready"}</span>
                        {done && latest ? (
                          <div
                            className="assess-ring sm cm-num"
                            style={{ "--p": latest.score, "--c": ringColor(latest.score) } as React.CSSProperties}
                          >
                            <span>{latest.score}%</span>
                          </div>
                        ) : (
                          <span className="text-[12px] text-[#A1A1AA]">{quiz.totalQuestions} questions</span>
                        )}
                      </div>

                      <div>
                        <div className="assess-meta">
                          <span className="assess-dot" style={{ "--assess-color": subjectColor } as React.CSSProperties} />
                          {subjectTitle}
                        </div>
                        <h3 className="line-clamp-2 text-[15px] font-semibold text-[#E5E5E5] mt-1.5 leading-snug">{title}</h3>
                        <div className="assess-meta mt-1.5">
                          <span>{quiz.totalQuestions} Qs</span>
                          <span className="assess-sep">·</span>
                          <span className="capitalize">{quiz.difficulty}</span>
                          <span className="assess-sep">·</span>
                          <span>~{estimatedMinutesFrom(quiz.totalQuestions)} min</span>
                          <span className="assess-sep">·</span>
                          <span>{dateLabel}</span>
                        </div>
                        <div className="assess-key mt-2.5">Key topic: <b>{topic}</b></div>
                      </div>

                      <div className="assess-foot">
                        <span>{done ? "Retake and review" : "Start quiz"}</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
            {subjects.length > 0 && (
              <div style={{ "--i": 2 } as React.CSSProperties} className="assess-card assess-rec cm-card cm-reveal mt-4">
                <p className="assess-eyebrow">RECOMMENDED NEXT</p>
                {recommendation ? (
                  <>
                    <div className="assess-row" style={{ margin: "6px 0 14px" }}>
                      <div className="min-w-0">
                        <h3 className="text-[18px] font-semibold text-[#E5E5E5] truncate">{recommendation.topic}</h3>
                        <span className="text-[12px] text-[#A1A1AA]">{recommendation.subjectTitle}</span>
                      </div>
                      <div
                        className="assess-ring cm-num"
                        style={{ "--p": recommendation.score, "--c": ringColor(recommendation.score) } as React.CSSProperties}
                      >
                        <span>{recommendation.score}%</span>
                      </div>
                    </div>
                    <p className="text-[13px] text-[#A1A1AA] mb-4">
                      Your lowest topic. A short focused quiz can lift your average the fastest.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedSubjectId(recommendation.subjectId)}
                      className="assess-ghost"
                    >
                      Practice this →
                    </button>
                  </>
                ) : (
                  <div className="flex flex-1 flex-col justify-center">
                    <p className="text-[13px] text-[#A1A1AA]">Take your first quiz to get a recommendation.</p>
                  </div>
                )}
              </div>
            )}
              </div>
          </>
        )}
      </div>
    </PageTransition>
  );
}

function estimatedMinutesFrom(questionCount: number): number {
  return Math.round(questionCount * 1.2);
}
