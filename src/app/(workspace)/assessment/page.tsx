"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Play,
  RotateCcw,
  ArrowRight,
  BookOpen,
  Clock,
  Layers,
  Award,
} from "lucide-react";
import { Subject, Assessment, AssessmentAttempt } from "@/types";
import { getStoredSubjects } from "@/lib/subject-store";
import { getStoredAssessments, getStoredQuizAttempts } from "@/lib/starter-data";
import { createAssessmentQuiz } from "@/lib/assessment/assessment-service";
import { PageTransition } from "@/components/layout/page-transition";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAuth } from "@/components/auth/auth-provider";
import { publishAssessmentEvent } from "@/lib/cpie/assessment-events-client";
import { isTemporaryDashboardEnabled, TEMPORARY_DASHBOARD_USER_ID } from "@/lib/services/temporary-dashboard";

export default function AssessmentLandingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [subjects, setSubjects] = useState<Subject[]>(() => getStoredSubjects());
  const [assessments, setAssessments] = useState<Assessment[]>(() => getStoredAssessments());
  const [attempts, setAttempts] = useState<AssessmentAttempt[]>(() => getStoredQuizAttempts());

  const [selectedSubjectId, setSelectedSubjectId] = useState(() => subjects[0]?.id || "");
  const [selectedDifficulty, setSelectedDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(5);

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0] || null;

  const handleStartQuiz = () => {
    if (!activeSubject) return;
    const { assessment } = createAssessmentQuiz({
      subjectId: activeSubject.id,
      subjectTitle: activeSubject.title,
      difficulty: selectedDifficulty,
      questionCount,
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
      `/assessment/${assessment.id}?subjectId=${encodeURIComponent(activeSubject.id)}&difficulty=${selectedDifficulty}&count=${questionCount}`
    );
  };

  useEffect(() => {
    const handleUpdate = () => {
      setSubjects(getStoredSubjects());
      setAssessments(getStoredAssessments());
      setAttempts(getStoredQuizAttempts());
    };
    window.addEventListener("comega_attempts_updated", handleUpdate);
    window.addEventListener("comega_subjects_updated", handleUpdate);
    window.addEventListener("comega_data_initialized", handleUpdate);
    return () => {
      window.removeEventListener("comega_attempts_updated", handleUpdate);
      window.removeEventListener("comega_subjects_updated", handleUpdate);
      window.removeEventListener("comega_data_initialized", handleUpdate);
    };
  }, []);

  return (
    <PageTransition>
    <div className="app-page font-sans max-w-5xl">
      {/* ── 1. Header ── */}
      <div className="app-page-header">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[#E5E5E5]">
            Skill Assessment
          </h1>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-white/[0.04] border border-white/[0.08] text-[12px] font-medium text-[#E5E5E5]">
          <Award className="w-3.5 h-3.5 text-[#579BFF]" />
          <span>Self-Practice</span>
        </div>
      </div>

      {/* ── 2. Quiz Configuration Hub ── */}
      <div className="p-5 sm:p-6 rounded-[var(--radius-card-outer)] bg-[#242424]/72 backdrop-blur-md border border-white/[0.08] space-y-5 shadow-sm">
        <div className="app-section-label flex items-center gap-2 text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
          <Sparkles className="w-3.5 h-3.5 text-[#579BFF]" />
          Create a Practice Quiz
        </div>

        {/* 1. Subject Selection */}
        <div className="space-y-2">
          <label className="block text-[12px] font-medium text-[#A1A1AA]">
            Choose Subject
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {subjects.length === 0 ? (
              <div className="sm:col-span-3 p-4 rounded-[10px] bg-[#181818]/60 border border-white/[0.06] text-[13px] text-[#A1A1AA] flex items-center justify-between">
                <span>No subjects created yet. Add a subject in Library first.</span>
                <Link href="/library" className="text-[#579BFF] hover:underline font-medium text-[12px]">Go to Library</Link>
              </div>
            ) : (
              subjects.map((sub) => {
                const isSelected = sub.id === selectedSubjectId;
                return (
                  <button
                    key={sub.id}
                    onClick={() => setSelectedSubjectId(sub.id)}
                    className={`p-3.5 sm:p-4 rounded-[10px] border text-left transition-all duration-200 ${
                      isSelected
                        ? "bg-[#282828] border-white/25 text-white shadow-sm"
                        : "bg-[#181818]/80 border-white/[0.08] text-[#A1A1AA] hover:text-[#E5E5E5] hover:border-white/[0.18] hover:bg-[#202020]"
                    }`}
                  >
                    <div className="text-[14px] font-medium truncate text-[#E5E5E5]">{sub.title}</div>
                    <div className="text-[12px] text-[#A1A1AA] mt-1.5 flex items-center gap-1.5 font-normal">
                      <BookOpen className="w-3.5 h-3.5 text-[#579BFF]" />
                      <span>{sub.documentCount} PDFs indexed</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* 2. Difficulty & Question Count */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[#A1A1AA]">
              Difficulty
            </label>
            <SegmentedControl
              value={selectedDifficulty}
              onChange={(value) => setSelectedDifficulty(value)}
              ariaLabel="Quiz difficulty"
              options={(["easy", "medium", "hard"] as const).map((value) => ({
                value,
                label: value.charAt(0).toUpperCase() + value.slice(1),
              }))}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[#A1A1AA]">
              Questions
            </label>
            <SegmentedControl
              value={questionCount}
              onChange={(value) => setQuestionCount(value as 5 | 10 | 15)}
              ariaLabel="Question count"
              options={[5, 10, 15].map((value) => ({ value, label: `${value} Qs` }))}
            />
          </div>
        </div>

        {/* How it works */}
        <div className="p-3.5 sm:p-4 rounded-[10px] bg-[#181818]/60 border border-white/[0.06] space-y-1.5 text-[13px] text-[#A1A1AA] leading-relaxed">
          <div className="font-medium text-[#E5E5E5] flex items-center gap-1.5 text-[13px]">
            <Layers className="w-3.5 h-3.5 text-[#579BFF]" />
            How this quiz works:
          </div>
          <div>• Questions test key ideas from your {activeSubject?.title || "selected subject"} notes.</div>
          <div>• You will see clear explanations for every question right after submitting.</div>
        </div>

        {/* Launch CTA */}
        {activeSubject ? (
          <button
            onClick={handleStartQuiz}
            className="w-full h-12 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] sm:text-[14px] font-medium flex items-center justify-center gap-2 shadow-sm transition-all duration-200 active:scale-[0.98] cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-[#121212] text-[#121212]" />
            Start Practice Quiz ({questionCount} Questions)
          </button>
        ) : (
          <Link
            href="/library"
            className="w-full h-12 rounded-[10px] bg-white/[0.08] hover:bg-white/[0.12] text-[#E5E5E5] text-[13px] sm:text-[14px] font-medium flex items-center justify-center gap-2 shadow-sm transition-all duration-200"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#579BFF]" />
            Create a Subject in Library to Start
          </Link>
        )}
      </div>

      {/* ── 3. Assessment History ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
            Available Quizzes
          </h2>
          <span className="text-[12px] text-[#71717A] font-normal">
            {attempts.length > 0 ? `${attempts.length} completed` : assessments.length > 0 ? `${assessments.length} ready to practice` : "No quizzes yet"}
          </span>
        </div>

        {assessments.length === 0 ? (
          <div className="app-empty-state bg-[#242424]/40 border border-white/[0.06] text-[#A1A1AA] text-[13px]">
            <p>No assessments created yet. Study in AI Tutor or add study materials to generate quizzes.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
            {assessments.map((quiz) => {
              const latestAttempt = attempts.find((a) => a.assessmentId === quiz.id);
              const subTitle = subjects.find((s) => s.id === quiz.subjectId)?.title || "Subject";

              return (
                <div
                  key={quiz.id}
                  className="p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[#242424]/72 backdrop-blur-md border border-white/[0.08] hover:border-white/[0.18] transition-all duration-200 ease-out flex flex-col justify-between space-y-3.5 group hover:bg-[#282828]/80 shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      {latestAttempt ? (
                        <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[6px] bg-[#55C98A]/10 text-[#55C98A] border border-[#55C98A]/20 tabular-nums">
                          {latestAttempt.score}% Score
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[6px] bg-[#579BFF]/10 text-[#579BFF] border border-[#579BFF]/20">
                          Ready
                        </span>
                      )}
                      <span className="text-[12px] text-[#71717A] flex items-center gap-1 font-normal">
                        <Clock className="w-3 h-3 text-[#71717A]" /> {latestAttempt ? "Completed" : `${quiz.totalQuestions} Questions`}
                      </span>
                    </div>

                    <h3 className="text-[14px] sm:text-[15px] font-medium text-[#E5E5E5] group-hover:text-white transition-colors leading-snug">
                      {quiz.title}
                    </h3>
                    <p className="text-[12px] text-[#A1A1AA] mt-0.5 font-normal">
                      {subTitle} • {quiz.totalQuestions} Questions
                    </p>

                    {quiz.configuration?.targetTopics?.[0] && (
                      <div className="mt-2.5 text-[12px] text-[#E8C65A] flex items-center gap-1.5 bg-[#E8C65A]/10 p-2 sm:p-2.5 rounded-[8px] border border-[#E8C65A]/20 font-normal">
                        <RotateCcw className="w-3 h-3 text-[#E8C65A] shrink-0" />
                        <span className="truncate">Key topic: {quiz.configuration.targetTopics[0]}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-white/[0.06]">
                    <Link
                      href={`/assessment/${quiz.id}`}
                      className="text-[12px] sm:text-[13px] font-medium text-[#A1A1AA] group-hover:text-[#E5E5E5] flex items-center justify-between transition-colors"
                    >
                      <span>{latestAttempt ? "Retake Quiz & Review" : "Start Practice Quiz"}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#71717A] group-hover:text-[#E5E5E5] group-hover:translate-x-0.5 transition-transform" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
    </PageTransition>
  );
}
