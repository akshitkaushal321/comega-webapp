"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  TrendingUp,
  Target,
  Brain,
  FileQuestion,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { LearningInsights, TopicSignal } from "@/types";

interface LearningStrengthsWeaknessesProps {
  insights?: LearningInsights;
  fallbackTopicSignals?: TopicSignal[];
  /** When true, the in-card "Recommended next action" block is not rendered (it lives in the dashboard header instead). */
  hideRecommendedAction?: boolean;
  /** Reports the current recommended next action so the dashboard header can render it. */
  onRecommendedActionChange?: (action: { text: string; href: string } | null) => void;
}

export function LearningStrengthsWeaknesses({
  insights,
  fallbackTopicSignals,
  hideRecommendedAction = false,
  onRecommendedActionChange,
}: LearningStrengthsWeaknessesProps) {
  const hasInsights = Boolean(
    insights &&
      ((insights.strengths?.length ?? 0) > 0 || (insights.weaknesses?.length ?? 0) > 0)
  );

  const strengths = insights?.strengths ?? [];
  const weaknesses = hasInsights
    ? (insights?.weaknesses ?? [])
    : fallbackTopicSignals && fallbackTopicSignals.length > 0
    ? fallbackTopicSignals.map((s) => ({
        topic: s.topic,
        subjectId: s.subjectId,
        subjectTitle: s.subjectTitle,
        accuracyRate: s.accuracyRate ?? 40,
        attemptCount: 1,
        totalQuestions: 2,
        correctQuestions: 0,
        repeatedMistakes: 1,
        trend: "declining" as const,
        explanation: "Needs more practice",
        recommendation: `Practice ${s.topic} with a 10-question quiz.`,
        recommendationHref: "/assessment",
        recommendationAction: "Take Quiz",
        status: "weakness" as const,
        lastTestedAt: s.lastTestedAt,
      }))
    : [];

  const [strengthIndex, setStrengthIndex] = useState(0);
  const [weaknessIndex, setWeaknessIndex] = useState(0);

  const totalAnalyzed = strengths.length + weaknesses.length;

  const currentStrength = strengths[strengthIndex % Math.max(1, strengths.length)];
  const currentWeakness = weaknesses[weaknessIndex % Math.max(1, weaknesses.length)];

  // Determine next action text
  let nextActionText = "Complete practice quizzes to receive personalized AI study recommendations.";
  let nextActionHref = "/assessment";
  if (currentWeakness) {
    nextActionText = currentWeakness.recommendation || `Practice ${currentWeakness.topic} with a 10-question quiz.`;
    nextActionHref = currentWeakness.recommendationHref || (currentWeakness.subjectId
      ? `/assessment?subjectId=${currentWeakness.subjectId}`
      : "/assessment");
  } else if (currentStrength) {
    nextActionText = currentStrength.recommendation || `Take a challenge quiz on ${currentStrength.topic} to maintain mastery.`;
    nextActionHref = currentStrength.recommendationHref || (currentStrength.subjectId
      ? `/assessment?subjectId=${currentStrength.subjectId}`
      : "/assessment");
  }

  useEffect(() => {
    onRecommendedActionChange?.(
      totalAnalyzed > 0 ? { text: nextActionText, href: nextActionHref } : null
    );
  }, [nextActionText, nextActionHref, totalAnalyzed, onRecommendedActionChange]);

  return (
    <div style={{ "--i": 0 } as React.CSSProperties} className="flex flex-1 flex-col p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] shadow-sm font-sans space-y-5 transition-all duration-200 hover:border-white/[0.14] cm-card cm-reveal">
      {/* ── Section Header ── */}
      <div>
        <h2 className="text-[16px] font-semibold text-white tracking-tight leading-tight">
          Learning Insights
        </h2>
        <p className="text-[13px] text-[#A1A1AA] font-normal mt-1">
          Based on assessment results and learning activity
        </p>
      </div>

      {/* ── Empty State when data is insufficient ── */}
      {totalAnalyzed === 0 ? (
        <div className="flex flex-1 flex-col justify-center py-8 px-4 rounded-[12px] bg-[var(--card-surface)] border border-white/[0.05] text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mx-auto text-[#71717A] cm-float">
            <Brain className="w-5 h-5 text-[#A1A1AA]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-[14px] font-medium text-[#E5E5E5]">No assessment insights yet</h3>
            <p className="text-[12px] text-[#A1A1AA] max-w-sm mx-auto font-normal leading-relaxed">
              Complete quizzes in Skill Assessment to see your learning strengths, weak topics, and targeted practice recommendations.
            </p>
          </div>
          <div className="pt-1">
            <Link
              href="/assessment"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.1] text-[#E5E5E5] text-[12px] font-medium border border-white/[0.08] transition-colors"
            >
              <FileQuestion className="w-3.5 h-3.5 text-[#579BFF]" />
              <span>Go to Skill Assessment</span>
              <ArrowRight className="w-3 h-3 text-[#A1A1AA]" />
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* ── Strengths and Weaknesses stacked vertically ── */}
          <div className="flex flex-1 flex-col gap-3">
            {/* ── Left Card: Strengths ── */}
            <div style={{ "--i": 1 } as React.CSSProperties} className="p-5 rounded-[12px] bg-[var(--card-surface)] border border-white/[0.04] flex flex-1 flex-col justify-between shadow-sm hover:border-white/[0.08] transition-all cm-card cm-reveal">
              <div>
                {/* Header Row */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#10B981] stroke-[1.35]" />
                    <span className="text-[14px] font-semibold text-white">
                      Strengths
                    </span>
                  </div>

                  {strengths.length > 1 && (
                    <div className="flex items-center gap-1 text-[11px] text-[#71717A]">
                      <button
                        type="button"
                        onClick={() =>
                          setStrengthIndex(
                            (prev) => (prev - 1 + strengths.length) % strengths.length
                          )
                        }
                        className="p-1 rounded hover:bg-white/[0.06] hover:text-[#E5E5E5] transition-colors"
                        aria-label="Previous strength"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="tabular-nums">
                        {strengthIndex + 1}/{strengths.length}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setStrengthIndex((prev) => (prev + 1) % strengths.length)
                        }
                        className="p-1 rounded hover:bg-white/[0.06] hover:text-[#E5E5E5] transition-colors"
                        aria-label="Next strength"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {currentStrength ? (
                  <>
                    {/* Performance percentage */}
                    <div className="text-[34px] sm:text-[38px] font-bold text-[#10B981] tracking-tight leading-none mb-3 tabular-nums cm-num">
                      {currentStrength.accuracyRate}%
                    </div>

                    {/* Topic name */}
                    <div className="text-[15px] font-semibold text-white leading-snug mb-1 truncate">
                      {currentStrength.topic}
                    </div>

                    {/* Short explanation */}
                    <div className="text-[13px] text-[#A1A1AA] font-normal leading-relaxed mb-3">
                      {currentStrength.explanation || "Strong assessment performance"}
                    </div>

                    {/* Subject */}
                    <div className="text-[13px] sm:text-[14px] font-semibold text-white truncate">
                      {currentStrength.subjectTitle}
                    </div>
                  </>
                ) : (
                  <div className="py-6 text-[#71717A] text-[13px] leading-relaxed">
                    No topics currently meet the 70% strength threshold. Complete more quizzes to build strengths!
                  </div>
                )}
              </div>
            </div>

            {/* ── Right Card: Weaknesses ── */}
            <div style={{ "--i": 2 } as React.CSSProperties} className="p-5 rounded-[12px] bg-[var(--card-surface)] border border-white/[0.04] flex flex-1 flex-col justify-between shadow-sm hover:border-white/[0.08] transition-all cm-card cm-reveal">
              <div>
                {/* Header Row */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-[#F97316] stroke-[1.35]" />
                    <span className="text-[14px] font-semibold text-white">
                      Weaknesses
                    </span>
                  </div>

                  {weaknesses.length > 1 && (
                    <div className="flex items-center gap-1 text-[11px] text-[#71717A]">
                      <button
                        type="button"
                        onClick={() =>
                          setWeaknessIndex(
                            (prev) => (prev - 1 + weaknesses.length) % weaknesses.length
                          )
                        }
                        className="p-1 rounded hover:bg-white/[0.06] hover:text-[#E5E5E5] transition-colors"
                        aria-label="Previous weakness"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="tabular-nums">
                        {weaknessIndex + 1}/{weaknesses.length}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setWeaknessIndex((prev) => (prev + 1) % weaknesses.length)
                        }
                        className="p-1 rounded hover:bg-white/[0.06] hover:text-[#E5E5E5] transition-colors"
                        aria-label="Next weakness"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {currentWeakness ? (
                  <>
                    {/* Performance percentage */}
                    <div className="text-[34px] sm:text-[38px] font-bold text-[#F97316] tracking-tight leading-none mb-3 tabular-nums cm-num">
                      {currentWeakness.accuracyRate}%
                    </div>

                    {/* Topic name */}
                    <div className="text-[15px] font-semibold text-white leading-snug mb-1 truncate">
                      {currentWeakness.topic}
                    </div>

                    {/* Short explanation */}
                    <div className="text-[13px] text-[#A1A1AA] font-normal leading-relaxed mb-3">
                      {currentWeakness.explanation || "Needs more practice"}
                    </div>

                    {/* Subject */}
                    <div className="text-[13px] sm:text-[14px] font-semibold text-white truncate">
                      {currentWeakness.subjectTitle}
                    </div>
                  </>
                ) : (
                  <div className="py-6 text-[#71717A] text-[13px] leading-relaxed">
                    No weak topics detected. Great job keeping your quiz accuracy high!
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── Recommended Next Action Section Below Both Cards ── */}
          {!hideRecommendedAction && (
          <div className="border-t border-white/[0.08] pt-5 space-y-1.5">
            <h3 className="text-[14px] font-semibold text-white">
              Recommended next action
            </h3>
            <Link
              href={nextActionHref}
              className="text-[13.5px] text-[#D4D4D8] hover:text-white transition-colors block w-fit"
            >
              {nextActionText}
            </Link>
          </div>
          )}
        </>
      )}
    </div>
  );
}
