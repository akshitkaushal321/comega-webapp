"use client";

import {
  Clock,
  Pause,
  Play,
  Flag,
  ArrowRight,
  ArrowLeft,
  HelpCircle,
} from "lucide-react";
import type { QuizQuestion, ConfidenceLevel } from "@/types/assessment";

interface QuestionViewProps {
  question: QuizQuestion;
  currentIdx: number;
  total: number;
  selectedAnswer?: number;
  selectedConfidence?: ConfidenceLevel;
  isFlagged?: boolean;
  timeRemaining?: number | null; // null if untimed, seconds if timed
  elapsedSeconds: number;
  isPaused: boolean;
  onSelectOption: (idx: number) => void;
  onSelectConfidence: (level: ConfidenceLevel) => void;
  onToggleFlag: () => void;
  onTogglePause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onJumpToQuestion: (idx: number) => void;
  answeredIndices: Set<number>;
  flaggedIndices: Set<number>;
  isLastQuestion: boolean;
}

export function QuestionView({
  question,
  currentIdx,
  total,
  selectedAnswer,
  selectedConfidence = "medium",
  isFlagged = false,
  timeRemaining,
  elapsedSeconds,
  isPaused,
  onSelectOption,
  onSelectConfidence,
  onToggleFlag,
  onTogglePause,
  onPrevious,
  onNext,
  onJumpToQuestion,
  answeredIndices,
  flaggedIndices,
  isLastQuestion,
}: QuestionViewProps) {
  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = secs % 60;
    return `${mins}:${s < 10 ? "0" : ""}${s}`;
  };

  const isSelected = selectedAnswer !== undefined;

  return (
    <div className="space-y-4 font-sans max-w-2xl mx-auto">
      {/* ── Top Bar: Timer, Pause, Question Counter & Flag ── */}
      <div className="flex items-center justify-between pb-3 border-b border-white/[0.08] text-[12px]">
        {/* Timer */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[var(--card-surface)] border border-white/[0.08] text-[#E5E5E5] tabular-nums font-medium">
            <Clock className="w-3.5 h-3.5 text-[#579BFF]" />
            <span>
              {timeRemaining !== null && timeRemaining !== undefined
                ? formatTime(timeRemaining)
                : formatTime(elapsedSeconds)}
            </span>
          </div>

          <button
            type="button"
            onClick={onTogglePause}
            className="w-10 h-10 rounded-[6px] text-[#71717A] hover:text-[#E5E5E5] hover:bg-white/[0.04] transition-colors"
            title={isPaused ? "Resume quiz" : "Pause quiz"}
            aria-label={isPaused ? "Resume quiz" : "Pause quiz"}
          >
            {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Flag for review & Question count */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleFlag}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border text-[11px] font-medium transition-all ${
              isFlagged
                ? "bg-[#E8C65A]/15 border-[#E8C65A]/30 text-[#E8C65A]"
                : "bg-white/[0.03] border-white/[0.08] text-[#A1A1AA] hover:text-[#E5E5E5]"
            }`}
          >
            <Flag className={`w-3 h-3 ${isFlagged ? "fill-current" : ""}`} />
            <span>{isFlagged ? "Flagged" : "Review Later"}</span>
          </button>

          <span className="text-[12px] font-medium text-[#E5E5E5] bg-white/[0.04] px-2.5 py-1 rounded-[6px] border border-white/[0.08] tabular-nums">
            {currentIdx + 1} of {total}
          </span>
        </div>
      </div>

      {/* ── Question Navigator Pills ── */}
      <div className="flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-none">
        {Array.from({ length: total }, (_, i) => {
          const isCurrent = i === currentIdx;
          const isAnswered = answeredIndices.has(i);
          const hasFlag = flaggedIndices.has(i);

          return (
            <button
              key={i}
              type="button"
              onClick={() => onJumpToQuestion(i)}
              aria-label={`Go to question ${i + 1}`}
              className={`w-10 h-10 sm:w-8 sm:h-8 rounded-[7px] text-[11px] font-medium shrink-0 flex items-center justify-center transition-all ${
                isCurrent
                  ? "bg-[#579BFF] text-[#121212] font-semibold ring-2 ring-[#579BFF]/30"
                  : hasFlag
                  ? "bg-[#E8C65A]/20 text-[#E8C65A] border border-[#E8C65A]/30"
                  : isAnswered
                  ? "bg-[var(--card-surface)] text-[#E5E5E5] border border-white/[0.14]"
                  : "bg-white/[0.03] text-[#71717A] border border-white/[0.06] hover:text-[#A1A1AA]"
              }`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      {/* ── Progress Bar ── */}
      <div className="w-full bg-[#141414] h-1.5 rounded-full overflow-hidden border border-white/[0.06]">
        <div
          className="h-full bg-[#579BFF] transition-all duration-300 rounded-full"
          style={{ width: `${((currentIdx + 1) / total) * 100}%` }}
        />
      </div>

      {/* ── Paused Overlay ── */}
      {isPaused ? (
        <div className="p-8 sm:p-12 rounded-[14px] bg-[var(--card-bg)] border border-white/[0.1] text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-white/[0.06] border border-white/[0.1] flex items-center justify-center mx-auto text-[#E8C65A]">
            <Pause className="w-5 h-5 fill-current" />
          </div>
          <h3 className="text-[16px] font-semibold text-[#E5E5E5]">Quiz Paused</h3>
          <p className="text-[12px] text-[#A1A1AA] max-w-xs mx-auto">
            Take a breather. The timer is halted. Click resume whenever you are ready to continue.
          </p>
          <button
            type="button"
            onClick={onTogglePause}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium shadow-sm transition-all"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Resume Quiz</span>
          </button>
        </div>
      ) : (
        /* ── Active Question Card ── */
        <div className="p-5 sm:p-6 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] space-y-5 shadow-sm animate-fade-in">
          {/* Topic & Difficulty Header */}
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-[#579BFF] uppercase">
              Topic: {question.topic}
            </span>
            {question.difficulty && (
              <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[5px] bg-white/[0.04] text-[#A1A1AA] border border-white/[0.08]">
                {question.difficulty}
              </span>
            )}
          </div>

          {/* Prompt */}
          <h2 className="text-[15px] sm:text-[17px] font-medium text-[#E5E5E5] leading-relaxed">
            {question.prompt}
          </h2>

          {/* Multiple Choice Options */}
          <div className="space-y-2">
            {question.choices.map((choice, idx) => {
              const isChosen = selectedAnswer === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectOption(idx)}
                  className={`w-full p-3.5 sm:p-4 rounded-[10px] border text-left text-[13px] sm:text-[14px] transition-all duration-200 flex items-start gap-3 ${
                    isChosen
                      ? "bg-[var(--card-surface)] border-white/30 text-white shadow-sm ring-1 ring-white/10"
                      : "bg-[var(--card-bg)] border-white/[0.08] text-[#D1D5DB] hover:text-[#E5E5E5] hover:border-white/[0.18] hover:bg-[#202020]"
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

          {/* ── Confidence Selector (Metacognitive Calibration) ── */}
          <div className="p-3 sm:p-3.5 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.06] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#A1A1AA] flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5 text-[#579BFF]" /> How confident are you in this answer?
              </span>
              <span className="text-[10px] text-[#71717A]">Self-calibration</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { level: "low" as const, label: "Guessing", desc: "Uncertain" },
                  { level: "medium" as const, label: "Somewhat Sure", desc: "Moderate" },
                  { level: "high" as const, label: "Certain", desc: "High Confidence" },
                ] as const
              ).map(({ level, label }) => {
                const isSelectedConf = selectedConfidence === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => onSelectConfidence(level)}
                    className={`py-1.5 px-2 rounded-[7px] border text-[11px] font-medium transition-all ${
                      isSelectedConf
                        ? level === "high"
                          ? "bg-[#55C98A]/15 border-[#55C98A]/30 text-[#55C98A]"
                          : level === "medium"
                          ? "bg-[#E8C65A]/15 border-[#E8C65A]/30 text-[#E8C65A]"
                          : "bg-[#579BFF]/15 border-[#579BFF]/30 text-[#579BFF]"
                        : "bg-white/[0.02] border-white/[0.06] text-[#71717A] hover:text-[#A1A1AA]"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── Bottom Controls: Previous / Next / Submit ── */}
          <div className="flex items-center justify-between pt-3 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={onPrevious}
              disabled={currentIdx === 0}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-[#A1A1AA] hover:text-[#E5E5E5] disabled:opacity-30 transition-colors px-2 py-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!isSelected}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white disabled:opacity-30 text-[#121212] text-[13px] sm:text-[14px] font-medium shadow-sm transition-all duration-200 active:scale-[0.99]"
            >
              <span>{isLastQuestion ? "Submit Quiz" : "Next Question"}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#121212]" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
