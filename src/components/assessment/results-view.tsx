"use client";

import Link from "next/link";
import {
  CheckCircle2,
  XCircle,
  Sparkles,
  RotateCcw,
  Clock,
  BookOpen,
  ArrowRight,
  FileText,
  Award,
  Layers,
} from "lucide-react";
import type {
  QuizQuestion,
  ConfidenceLevel,
  MetacognitiveMatrix,
  ExplainItBackSubmission,
} from "@/types/assessment";

interface ResultsViewProps {
  score: number;
  total: number;
  timeSpentSeconds: number;
  questions: QuizQuestion[];
  responses: Record<number | string, number>;
  confidences?: Record<number | string, ConfidenceLevel>;
  explainSubmissions?: Record<string, ExplainItBackSubmission>;
  topicAccuracy: Record<string, number>;
  weakTopics: string[];
  feedbackSummary: string;
  matrix: MetacognitiveMatrix;
  onRetake: () => void;
  onOpenMistakeNotebook?: () => void;
}

export function ResultsView({
  score,
  total,
  timeSpentSeconds,
  questions,
  responses,
  confidences = {},
  explainSubmissions = {},
  topicAccuracy,
  weakTopics,
  feedbackSummary,
  matrix,
  onRetake,
  onOpenMistakeNotebook,
}: ResultsViewProps) {
  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = secs % 60;
    return `${mins}m ${s}s`;
  };

  const correctCount = questions.filter(
    (q, i) => (responses[i] !== undefined ? responses[i] : responses[q.id]) === q.answerKey
  ).length;

  return (
    <div className="space-y-6 font-sans max-w-2xl mx-auto animate-fade-in">
      {/* ── 1. Hero Score Banner ── */}
      <div className="p-6 sm:p-7 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm text-center space-y-3">
        <div
          className={`inline-flex items-center justify-center w-10 h-10 rounded-[10px] border mb-1 ${
            score >= 80
              ? "bg-[#55C98A]/10 text-[#55C98A] border-[#55C98A]/25"
              : score >= 60
              ? "bg-[#E8C65A]/10 text-[#E8C65A] border-[#E8C65A]/25"
              : "bg-[#E05252]/10 text-[#E05252] border-[#E05252]/25"
          }`}
        >
          <Award className="w-5 h-5" />
        </div>

        <div>
          <h2 className="text-[20px] sm:text-[22px] font-semibold text-[#E5E5E5]">
            Quiz Completed
          </h2>
          <div
            className={`text-4xl sm:text-5xl font-extrabold tracking-tight tabular-nums mt-1 ${
              score >= 80
                ? "text-[#55C98A]"
                : score >= 60
                ? "text-[#E8C65A]"
                : "text-[#E05252]"
            }`}
          >
            {score}%
          </div>
          <p className="text-[13px] text-[#A1A1AA] font-normal mt-1 leading-relaxed">
            {feedbackSummary} ({correctCount} of {total} correct)
          </p>
        </div>

        {/* Quick stat chips */}
        <div className="flex items-center justify-center gap-3 pt-2 text-[12px] text-[#A1A1AA] flex-wrap">
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-[8px] bg-[#161616] border border-white/[0.06]">
            <Clock className="w-3.5 h-3.5 text-[#579BFF]" />
            <span className="tabular-nums">Time: {formatTime(timeSpentSeconds)}</span>
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-[8px] bg-[#161616] border border-white/[0.06]">
            <BookOpen className="w-3.5 h-3.5 text-[#55C98A]" />
            <span className="tabular-nums">
              Pacing: ~{total > 0 ? Math.round(timeSpentSeconds / total) : 0}s / question
            </span>
          </div>
        </div>
      </div>

      {/* ── 2. Metacognitive Calibration Matrix ── */}
      <div className="p-5 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] space-y-3.5 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
            Metacognitive Confidence Analysis
          </span>
          <span className="text-[11px] text-[#71717A]">Confidence vs Accuracy</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-[10px] bg-[#55C98A]/10 border border-[#55C98A]/20">
            <span className="text-[10px] uppercase font-semibold text-[#55C98A] block">
              Mastered
            </span>
            <div className="text-[20px] font-bold text-[#E5E5E5] tabular-nums mt-0.5">
              {matrix.masteredCount}
            </div>
            <span className="text-[10px] text-[#A1A1AA]">High Confidence & Correct</span>
          </div>

          <div className="p-3 rounded-[10px] bg-[#E05252]/10 border border-[#E05252]/20">
            <span className="text-[10px] uppercase font-semibold text-[#E05252] block">
              Misconceptions
            </span>
            <div className="text-[20px] font-bold text-[#E5E5E5] tabular-nums mt-0.5">
              {matrix.misconceptionsCount}
            </div>
            <span className="text-[10px] text-[#A1A1AA]">High Confidence but Wrong</span>
          </div>

          <div className="p-3 rounded-[10px] bg-[#579BFF]/10 border border-[#579BFF]/20">
            <span className="text-[10px] uppercase font-semibold text-[#579BFF] block">
              Lucky Guesses
            </span>
            <div className="text-[20px] font-bold text-[#E5E5E5] tabular-nums mt-0.5">
              {matrix.luckyGuessesCount}
            </div>
            <span className="text-[10px] text-[#A1A1AA]">Low Confidence but Correct</span>
          </div>

          <div className="p-3 rounded-[10px] bg-[#E8C65A]/10 border border-[#E8C65A]/20">
            <span className="text-[10px] uppercase font-semibold text-[#E8C65A] block">
              Knowledge Gaps
            </span>
            <div className="text-[20px] font-bold text-[#E5E5E5] tabular-nums mt-0.5">
              {matrix.knowledgeGapsCount}
            </div>
            <span className="text-[10px] text-[#A1A1AA]">Low Confidence & Wrong</span>
          </div>
        </div>
      </div>

      {/* ── 3. Topic-Wise Performance Breakdown ── */}
      {Object.keys(topicAccuracy).length > 0 && (
        <div className="p-5 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
              Topic Performance
            </span>
            <span className="text-[11px] text-[#71717A]">Accuracy Breakdown</span>
          </div>

          <div className="space-y-3">
            {Object.entries(topicAccuracy).map(([topic, acc]) => {
              const isStrong = acc >= 70;
              return (
                <div key={topic} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#E5E5E5] font-medium truncate max-w-[240px] sm:max-w-xs">
                      {topic}
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        isStrong ? "text-[#55C98A]" : acc >= 50 ? "text-[#E8C65A]" : "text-[#E05252]"
                      }`}
                    >
                      {acc}%
                    </span>
                  </div>
                  <div className="w-full bg-[#141414] h-1.5 rounded-full overflow-hidden border border-white/[0.04]">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        isStrong ? "bg-[#55C98A]" : acc >= 50 ? "bg-[#E8C65A]" : "bg-[#E05252]"
                      }`}
                      style={{ width: `${acc}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 4. AI Diagnostic Guidance & Mistake Notebook Link ── */}
      {weakTopics.length > 0 && (
        <div className="p-4 sm:p-5 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] flex items-start justify-between gap-4 shadow-sm">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E8C65A] uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-[#E8C65A]" />
              Diagnostic Study Recommendation
            </div>
            <p className="text-[13px] text-[#E5E5E5] leading-relaxed font-normal">
              Recorded in your <span className="font-semibold text-white">Mistake Notebook</span>:{" "}
              {weakTopics.join(", ")}. Review explanations below or launch a targeted drill.
            </p>
          </div>

          {onOpenMistakeNotebook && (
            <button
              type="button"
              onClick={onOpenMistakeNotebook}
              className="px-3 py-1.5 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.1] text-[12px] font-medium text-[#E5E5E5] border border-white/[0.08] transition-colors shrink-0 flex items-center gap-1"
            >
              <span>Notebook</span>
              <ArrowRight className="w-3 h-3 text-[#A1A1AA]" />
            </button>
          )}
        </div>
      )}

      {/* ── 5. Detailed Question Review ── */}
      <div className="space-y-3">
        <h3 className="text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
          Question-by-Question Review ({questions.length})
        </h3>

        <div className="space-y-3">
          {questions.map((q, idx) => {
            const userAnswer = responses[idx] !== undefined ? responses[idx] : responses[q.id];
            const isCorrect = userAnswer === q.answerKey;
            const confidence = confidences[idx] || confidences[q.id] || "medium";
            const explain = explainSubmissions[q.id];
            const isWritten = q.questionType === "explain_it_back" || q.questionType === "long_form" || q.questionType === "short_answer";

            return (
              <div
                key={q.id}
                className="p-4 sm:p-5 rounded-[12px] bg-[var(--card-bg)] border border-white/[0.07] space-y-3 shadow-sm"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-[5px] bg-[#579BFF]/10 text-[#579BFF] border border-[#579BFF]/20">
                        {q.topic}
                      </span>
                      <span className="text-[11px] text-[#71717A] capitalize">
                        Confidence: {confidence}
                      </span>
                    </div>
                    <span className="text-[13px] sm:text-[14px] font-medium text-[#E5E5E5] leading-relaxed block">
                      {idx + 1}. {q.prompt}
                    </span>
                  </div>

                  {isWritten ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#579BFF] bg-[#579BFF]/10 px-2.5 py-0.5 rounded-[6px] border border-[#579BFF]/20 font-medium shrink-0">
                      Score: {explain?.score ?? 0}%
                    </span>
                  ) : isCorrect ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#55C98A] bg-[#55C98A]/10 px-2 py-0.5 rounded-[6px] border border-[#55C98A]/20 font-medium shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#E05252] bg-[#E05252]/10 px-2 py-0.5 rounded-[6px] border border-[#E05252]/20 font-medium shrink-0">
                      <XCircle className="w-3.5 h-3.5" /> Incorrect
                    </span>
                  )}
                </div>

                {/* Explanation / Rationale */}
                {isWritten ? (
                  <div className="text-[12px] text-[#A1A1AA] bg-[#141414] p-3 rounded-[9px] border border-white/[0.05] space-y-1.5 leading-relaxed">
                    <div>
                      <span className="font-medium text-[#E5E5E5]">Model answer: </span>
                      <span className="font-normal">{q.sampleAnswer || q.rationale}</span>
                    </div>
                    {q.keyPoints && q.keyPoints.length > 0 && (
                      <div className="font-normal">Key points: {q.keyPoints.join(" · ")}</div>
                    )}
                    {explain && (
                      <div className="font-normal">{explain.clarityFeedback}</div>
                    )}
                    {q.evidence && (
                      <div className="italic text-[#8FBEFF]">From your material: “{q.evidence}”</div>
                    )}
                    {q.sourcePageLocator && (
                      <div className="text-[11px] text-[#579BFF] pt-0.5 flex items-center gap-1">
                        <FileText className="w-3 h-3" /> Note Source: {q.sourcePageLocator}
                      </div>
                    )}
                  </div>
                ) : q.choices.length > 0 && (
                  <div className="text-[12px] text-[#A1A1AA] bg-[#141414] p-3 rounded-[9px] border border-white/[0.05] space-y-1.5 leading-relaxed">
                    <div className="font-medium text-[#E5E5E5]">
                      Correct Answer: {q.choices[q.answerKey]}
                    </div>
                    {!isCorrect && userAnswer !== undefined && (
                      <div className="text-[#E05252]">Your Answer: {q.choices[userAnswer]}</div>
                    )}
                    <p className="font-normal">{q.rationale}</p>
                    {q.evidence && (
                      <div className="italic text-[#8FBEFF]">From your material: “{q.evidence}”</div>
                    )}
                    {q.sourcePageLocator && (
                      <div className="text-[11px] text-[#579BFF] pt-0.5 flex items-center gap-1">
                        <FileText className="w-3 h-3" /> Note Source: {q.sourcePageLocator}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── 6. Bottom Navigation Controls ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.08]">
        <button
          type="button"
          onClick={onRetake}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[13px] font-medium text-[#E5E5E5] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#A1A1AA]" />
          <span>Retake Quiz</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {weakTopics.length > 0 && (
            <>
              <Link
                href={`/tutor?topic=${encodeURIComponent(weakTopics[0])}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#579BFF]/10 hover:bg-[#579BFF]/20 border border-[#579BFF]/25 text-[13px] font-medium text-[#8FBEFF] transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Review in Tutor</span>
              </Link>
              <Link
                href={`/flashcards?topic=${encodeURIComponent(weakTopics[0])}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[13px] font-medium text-[#E5E5E5] transition-colors"
              >
                <Layers className="w-3.5 h-3.5 text-[#A1A1AA]" />
                <span>Make flashcards</span>
              </Link>
            </>
          )}
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[13px] font-medium text-[#E5E5E5] transition-colors"
          >
            <span>Dashboard</span>
          </Link>
          <Link
            href="/assessment"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium shadow-sm transition-all duration-200 active:scale-[0.98]"
          >
            <span>Return to Assessment Hub</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#121212]" />
          </Link>
        </div>
      </div>
    </div>
  );
}
