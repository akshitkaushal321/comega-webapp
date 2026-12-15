"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useSearchParams, useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  FileText,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { recordQuizAttempt, getStoredQuizQuestions } from "@/lib/starter-data";
import { persistQuizAttempt } from "@/lib/persistence/study-data";
import { useAuth } from "@/components/auth/auth-provider";
import { getStoredAssessments } from "@/lib/starter-data";
import { getStoredSubjects } from "@/lib/subject-store";
import { publishAssessmentEvent } from "@/lib/cpie/assessment-events-client";
import { isTemporaryDashboardEnabled, TEMPORARY_DASHBOARD_USER_ID } from "@/lib/services/temporary-dashboard";
import { evaluateExplainItBack } from "@/lib/assessment/assessment-service";
import { useStudySessionTracker } from "@/lib/use-study-session-tracker";
import type { QuizQuestion } from "@/types/assessment";

export default function QuizExecutionPage() {
  const params = useParams();
  const quizId = (params?.quizId as string) || "quiz-1";
  const searchParams = useSearchParams();
  const subjectId = searchParams.get("subjectId") || "";
  const { user } = useAuth();
  // Study-time tracking (starts when the student actually answers).
  const recordStudyActivity = useStudySessionTracker("skill_assessments", subjectId || null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [writtenAnswers, setWrittenAnswers] = useState<Record<number, string>>({});
  const [isSubmitted, setIsSubmitted] = useState(false);

  // Questions are only ever the source-based set stored at creation time.
  // If none are found (e.g. storage cleared), show the unavailable state
  // below instead of inventing generic questions.
  const [questions] = useState<QuizQuestion[]>(() => getStoredQuizQuestions(quizId));

  const question = questions[currentIdx];
  const total = questions.length;
  const isLongForm =
    question?.questionType === "long_form" ||
    question?.questionType === "short_answer" ||
    question?.questionType === "explain_it_back";
  const isSelected = isLongForm
    ? (writtenAnswers[currentIdx] ?? "").trim().length >= 15
    : selectedAnswers[currentIdx] !== undefined;

  useEffect(() => {
    if (!user?.id && !isTemporaryDashboardEnabled) return;
    const assessment = getStoredAssessments().find((a) => a.id === quizId) || getStoredAssessments()[0];
    if (!assessment) return;
    const eventUserId = user?.id || TEMPORARY_DASHBOARD_USER_ID;
    void publishAssessmentEvent({ userId: eventUserId, type: "assessment_started", subjectId, assessmentId: assessment.id, idempotencyKey: `assessment-start:${eventUserId}:${subjectId}:${assessment.id}`, metadata: { questionCount: questions.length } });
  }, [user?.id, subjectId, questions.length, quizId]);

  const handleSelectOption = (idx: number) => {
    if (isSubmitted) return;
    recordStudyActivity();
    setSelectedAnswers((prev) => ({ ...prev, [currentIdx]: idx }));
  };

  const getQuestionScore = (q: QuizQuestion, index: number) => {
    if (q.questionType === "long_form" || q.questionType === "short_answer" || q.questionType === "explain_it_back") {
      return evaluateExplainItBack({
        questionId: q.id,
        concept: q.topic,
        userExplanation: writtenAnswers[index] ?? "",
        keyPoints: q.keyPoints,
        rationale: q.rationale || q.sampleAnswer,
      }).score;
    }
    return selectedAnswers[index] === q.answerKey ? 100 : 0;
  };

  const calculateScore = () => {
    if (!total) return 0;
    const sum = questions.reduce((acc, q, i) => acc + getQuestionScore(q, i), 0);
    return Math.round(sum / total);
  };

  const handleNext = () => {
    if (currentIdx < total - 1) {
      setCurrentIdx((prev) => prev + 1);
    } else {
      recordStudyActivity();
      setIsSubmitted(true);
      const finalScore = calculateScore();
      const weakTopics = [...new Set(questions.filter((q, index) => getQuestionScore(q, index) < 60).map((q) => q.topic))];
      const topicTotals = new Map<string, { score: number; total: number }>();
      questions.forEach((quizQuestion, index) => {
        const result = topicTotals.get(quizQuestion.topic) || { score: 0, total: 0 };
        result.total += 1;
        result.score += getQuestionScore(quizQuestion, index);
        topicTotals.set(quizQuestion.topic, result);
      });
      const topicAccuracy = Object.fromEntries([...topicTotals].map(([topic, result]) => [topic, Math.round(result.score / result.total)]));
      const assessment = getStoredAssessments().find((item) => item.id === quizId) || getStoredAssessments()[0];
      const subject = getStoredSubjects().find((item) => item.id === subjectId) || (assessment?.subjectId ? getStoredSubjects().find((item) => item.id === assessment.subjectId) : undefined);
      const attemptId = `attempt-${Date.now()}`;
      const attempt = recordQuizAttempt({
        id: attemptId,
        assessmentId: quizId,
        userId: user?.id || (isTemporaryDashboardEnabled ? TEMPORARY_DASHBOARD_USER_ID : "guest"),
        responses: selectedAnswers,
        explainSubmissions: Object.fromEntries(
          questions
            .map((q, index) => (q.questionType === "long_form"
              ? [q.id, evaluateExplainItBack({
                  questionId: q.id,
                  concept: q.topic,
                  userExplanation: writtenAnswers[index] ?? "",
                  keyPoints: q.keyPoints,
                  rationale: q.rationale || q.sampleAnswer,
                })] as const
              : null))
            .filter((entry): entry is readonly [string, ReturnType<typeof evaluateExplainItBack>] => entry !== null)
        ),
        score: finalScore,
        total,
        weakTopics,
        topicAccuracy,
        subjectId: subject?.id || subjectId || assessment?.subjectId || "",
        subjectTitle: subject?.title || "",
        feedbackSummary:
          finalScore >= 80
            ? "Strong subject mastery"
            : "Review recommended key concepts",
      });
      // Mirror the local attempt into Supabase for signed-in users.
      if (user?.id && attempt[0]) void persistQuizAttempt(attempt[0], questions);
      if (user?.id || isTemporaryDashboardEnabled) void publishAssessmentEvent({
        userId: user?.id || TEMPORARY_DASHBOARD_USER_ID, type: "assessment_completed", subjectId, assessmentId: assessment?.id || quizId, attemptId,
        idempotencyKey: `assessment-complete:${attemptId}`,
        metadata: { score: finalScore, total, weakTopics, topicAccuracy, subjectTitle: subject?.title || "" },
      });
    }
  };

  if (!question || questions.length === 0) {
    return (
      <div className="workspace-jet-page max-w-xl mx-auto space-y-5 pt-8 text-center font-sans">
        <h2 className="text-[18px] font-semibold text-[#E5E5E5]">No questions found</h2>
        <p className="text-[13px] text-[#A1A1AA]">This assessment has no questions configured yet.</p>
        <Link href="/assessment" className="inline-flex items-center gap-1.5 text-[13px] text-[#579BFF] hover:underline">
          <ArrowLeft className="w-3.5 h-3.5" /> Return to Assessments
        </Link>
      </div>
    );
  }

  return (
    <div className="workspace-jet-page max-w-xl mx-auto space-y-5 pt-1 animate-fade-in font-sans">
      {/* Top Header */}
      <div style={{ "--i": 0 } as React.CSSProperties} className="flex items-center justify-between pb-3 border-b border-white/[0.08] cm-reveal">
        <Link
          href="/assessment"
          className="inline-flex items-center gap-1.5 text-[13px] text-[#A1A1AA] hover:text-[#E5E5E5] transition-colors font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Exit
        </Link>
        <span className="text-[12px] font-medium text-[#E5E5E5] bg-white/[0.04] px-2.5 py-1 rounded-[6px] border border-white/[0.08] tabular-nums cm-pop">
          Question {currentIdx + 1} of {total}
        </span>
      </div>

      {searchParams.get("source") === "bank" && (
        <div
          role="status"
          className="p-3 rounded-[10px] border border-[#FBBF24]/25 bg-[#FBBF24]/10 text-[12px] text-[#FCD34D]"
        >
          The AI generator was unavailable, so these questions come from the built-in
          practice bank. They may not match your uploaded notes exactly.
        </div>
      )}

      {/* Progress Bar */}
      <div style={{ "--i": 1 } as React.CSSProperties} className="w-full bg-[var(--card-surface)] h-1.5 rounded-full overflow-hidden border border-white/[0.08] cm-reveal">
        <div
          className="h-full bg-[#579BFF] transition-all duration-300 rounded-full cm-grow"
          style={{ width: `${((currentIdx + 1) / total) * 100}%` }}
        />
      </div>

      {!isSubmitted ? (
        /* Active Question Card */
        <div style={{ "--i": 2 } as React.CSSProperties} className="p-5 sm:p-6 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] space-y-5 shadow-sm cm-card cm-reveal">
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold tracking-wider text-[#579BFF] uppercase">
              Topic: {question.topic}
            </span>
            <h2 className="text-[16px] sm:text-[17px] font-medium text-[#E5E5E5] leading-relaxed">
              {question.prompt}
            </h2>
          </div>

          {isLongForm ? (
            <div className="space-y-2">
              <textarea
                rows={7}
                value={writtenAnswers[currentIdx] ?? ""}
                onChange={(e) => { recordStudyActivity(); setWrittenAnswers((prev) => ({ ...prev, [currentIdx]: e.target.value })); }}
                placeholder="Explain the concept in your own words. Cover the definition, the mechanism, and why it matters..."
                className="w-full p-3.5 sm:p-4 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.08] text-[13px] sm:text-[14px] text-[#E5E5E5] placeholder:text-[#71717A] focus:outline-none focus:border-white/25 leading-relaxed resize-y"
              />
              <p className="text-[11px] text-[#71717A]">
                Long-form response — write at least a few sentences. You will see a model answer after submitting.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {question.choices.map((choice, idx) => {
                const isChosen = selectedAnswers[currentIdx] === idx;
                return (
                  <button
                    key={idx}
                    onClick={() => handleSelectOption(idx)}
                    className={`w-full p-3.5 sm:p-4 rounded-[10px] border text-left text-[13px] sm:text-[14px] transition-all duration-200 flex items-start gap-3 cm-card cm-spot ${
                      isChosen
                        ? "bg-[var(--card-surface)] border-white/25 text-white shadow-sm"
                        : "bg-[var(--card-surface)] border border-white/[0.08] text-[#D1D5DB] hover:text-[#E5E5E5] hover:border-white/[0.18] hover:bg-[#202020]"
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-[6px] border flex items-center justify-center text-[11px] font-medium shrink-0 mt-0.5 transition-colors ${
                        isChosen
                          ? "bg-[#E5E5E5] text-[#121212] border-[#E5E5E5]"
                          : "border-white/[0.1] bg-[var(--card-surface)] text-[#A1A1AA]"
                      }`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="leading-snug font-normal text-[#E5E5E5]">{choice}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-white/[0.06]">
            <button
              onClick={() => setCurrentIdx((prev) => Math.max(0, prev - 1))}
              disabled={currentIdx === 0}
              className="text-[13px] font-medium text-[#A1A1AA] hover:text-[#E5E5E5] disabled:opacity-30 transition-colors px-2 py-1.5"
            >
              Previous
            </button>
            <button
              onClick={handleNext}
              disabled={!isSelected}
              className="px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white disabled:opacity-30 text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 active:scale-[0.99] cm-glow cm-sheen"
            >
              {currentIdx === total - 1 ? "Submit Quiz" : "Next Question"}
            </button>
          </div>
        </div>
      ) : (
        /* Results & Review */
        <div style={{ "--i": 2 } as React.CSSProperties} className="p-5 sm:p-6 rounded-[var(--radius-card-outer)] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] space-y-5 shadow-sm animate-fade-in cm-card cm-reveal">
          <div className="text-center space-y-2 pb-4 border-b border-white/[0.08]">
            <div className={`inline-flex items-center justify-center w-9 h-9 rounded-[8px] border mb-1 ${
              calculateScore() >= 80
                ? "bg-[#55C98A]/10 text-[#55C98A] border-[#55C98A]/25"
                : calculateScore() >= 50
                ? "bg-[#E8C65A]/10 text-[#E8C65A] border-[#E8C65A]/25"
                : "bg-[#E05252]/10 text-[#E05252] border-[#E05252]/25"
            }`}>
              <Sparkles className="w-4 h-4" />
            </div>
            <h2 className="text-[20px] sm:text-[22px] font-semibold text-[#E5E5E5]">Quiz Complete</h2>
            <div className={`text-3xl sm:text-4xl font-bold tabular-nums ${
              calculateScore() >= 80
                ? "text-[#55C98A]"
                : calculateScore() >= 50
                ? "text-[#E8C65A]"
                : "text-[#E05252]"
            }`}>
              {calculateScore()}%
            </div>
            <p className="text-[13px] text-[#A1A1AA] font-normal leading-relaxed">
              Great job! Review your answers and explanations below.
            </p>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
              Review Your Answers
            </h3>
            {questions.map((q, idx) => {
              const longForm = q.questionType === "long_form" || q.questionType === "short_answer" || q.questionType === "explain_it_back";
              const questionScore = getQuestionScore(q, idx);
              const isCorrect = questionScore >= 60;
              return (
                <div
                  key={q.id}
                  className="p-3.5 sm:p-4 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.08] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[13px] sm:text-[14px] font-medium text-[#E5E5E5] leading-relaxed">
                      {idx + 1}. {q.prompt}
                    </span>
                    {isCorrect ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#55C98A] bg-[#55C98A]/10 px-2 py-0.5 rounded-[6px] border border-[#55C98A]/20 font-medium shrink-0">
                        <CheckCircle2 className="w-3 h-3" /> Correct
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#E05252] bg-[#E05252]/10 px-2 py-0.5 rounded-[6px] border border-[#E05252]/20 font-medium shrink-0">
                        <XCircle className="w-3 h-3" /> Incorrect
                      </span>
                    )}
                  </div>

                  <div className="text-[12px] sm:text-[13px] text-[#A1A1AA] bg-[var(--card-surface)] p-3 sm:p-3.5 rounded-[8px] border border-white/[0.06] space-y-1.5 leading-relaxed">
                    {longForm ? (
                      <>
                        <div className="font-medium text-[#E5E5E5]">
                          Your answer: {(writtenAnswers[idx] ?? "").trim() || "No response"}
                        </div>
                        {q.sampleAnswer && (
                          <div className="leading-relaxed font-normal">
                            <span className="text-[#E5E5E5] font-medium">Model answer: </span>{q.sampleAnswer}
                          </div>
                        )}
                        {q.keyPoints && q.keyPoints.length > 0 && (
                          <div className="text-[11px] text-[#A1A1AA]">
                            Key points: {q.keyPoints.join(" · ")}
                          </div>
                        )}
                        <div className="text-[11px] tabular-nums">Score: {questionScore}%</div>
                      </>
                    ) : (
                      <div className="font-medium text-[#E5E5E5]">
                        Correct Answer: {q.choices[q.answerKey]}
                      </div>
                    )}
                    <div className="leading-relaxed font-normal">{q.rationale}</div>
                    {q.evidence && (
                      <div className="italic text-[#8FBEFF]">From your material: “{q.evidence}”</div>
                    )}
                    {q.sourcePageLocator && (
                      <div className="text-[12px] text-[#579BFF] pt-0.5 flex items-center gap-1.5 font-normal">
                        <FileText className="w-3 h-3 text-[#579BFF]" /> From your notes: {q.sourcePageLocator}
                      </div>
                    )}
                    {q.sourceUrl && /^https?:\/\//.test(q.sourceUrl) && (
                      <a
                        href={q.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[12px] text-[#A78BFA] pt-0.5 flex items-center gap-1.5 font-normal hover:underline"
                      >
                        <FileText className="w-3 h-3" /> External reference
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-white/[0.06]">
            <button
              onClick={() => {
                setSelectedAnswers({});
                setWrittenAnswers({});
                setCurrentIdx(0);
                setIsSubmitted(false);
              }}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#A1A1AA] hover:text-[#E5E5E5] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#A1A1AA]" />
              Retake Quiz
            </button>
            <Link
              href="/dashboard"
              className="px-3.5 py-1.5 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium shadow-sm transition-all duration-200 active:scale-[0.99] cm-glow cm-sheen"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
