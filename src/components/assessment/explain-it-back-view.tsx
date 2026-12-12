"use client";

import { useState } from "react";
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
  ArrowRight,
  Send,
  RotateCcw,
} from "lucide-react";
import type { QuizQuestion, ExplainItBackSubmission } from "@/types/assessment";
import { evaluateExplainItBack } from "@/lib/assessment/assessment-service";

interface ExplainItBackViewProps {
  question: QuizQuestion;
  existingSubmission?: ExplainItBackSubmission;
  onSubmitted: (submission: ExplainItBackSubmission) => void;
  onNext: () => void;
  isLastQuestion: boolean;
}

export function ExplainItBackView({
  question,
  existingSubmission,
  onSubmitted,
  onNext,
  isLastQuestion,
}: ExplainItBackViewProps) {
  const [text, setText] = useState(() => existingSubmission?.userExplanation || "");
  const [submission, setSubmission] = useState<ExplainItBackSubmission | null>(
    () => existingSubmission || null
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = () => {
    if (!text.trim() || text.trim().length < 10) return;
    setIsSubmitting(true);

    // Simulate natural AI feedback delay
    setTimeout(() => {
      const result = evaluateExplainItBack({
        questionId: question.id,
        concept: question.topic,
        userExplanation: text,
        keyPoints: question.keyPoints,
        rationale: question.rationale,
      });
      setSubmission(result);
      onSubmitted(result);
      setIsSubmitting(false);
    }, 450);
  };

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="space-y-4 font-sans">
      {/* Concept Header */}
      <div className="p-4 sm:p-5 rounded-[12px] bg-[var(--card-bg)] border border-white/[0.08] space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-[5px] bg-[#579BFF]/10 text-[#579BFF] border border-[#579BFF]/20">
            Feynman Technique • Explain It Back
          </span>
          <span className="text-[12px] text-[#A1A1AA]">{question.topic}</span>
        </div>
        <h3 className="text-[15px] sm:text-[16px] font-medium text-[#E5E5E5] leading-relaxed">
          {question.prompt}
        </h3>
        <p className="text-[12px] text-[#A1A1AA] leading-relaxed">
          Imagine teaching this idea to a fellow student with no prior background. Explain the core mechanism simply, clearly, and intuitively.
        </p>
      </div>

      {/* Textarea Input when not yet evaluated */}
      {!submission ? (
        <div className="space-y-3">
          <div className="relative">
            <textarea
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Start explaining in your own words here... What is it? How does it work? Why is it important?"
              className="w-full p-4 rounded-[12px] bg-[var(--card-surface)] border border-white/[0.08] text-[13px] sm:text-[14px] text-[#E5E5E5] placeholder:text-[#71717A] focus:outline-none focus:border-white/25 leading-relaxed resize-none transition-colors"
            />
            <div className="absolute right-3 bottom-3 text-[11px] text-[#71717A] font-medium tabular-nums">
              {wordCount} {wordCount === 1 ? "word" : "words"}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[#71717A]">
              Aim for at least 25 words with clear explanations.
            </span>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={text.trim().length < 15 || isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white disabled:opacity-35 text-[#121212] text-[13px] font-medium shadow-sm transition-all duration-200 active:scale-[0.98]"
            >
              {isSubmitting ? (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-[#121212] animate-spin" />
                  <span>Evaluating...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5 text-[#121212]" />
                  <span>Submit Explanation</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        /* Evaluation Results Display */
        <div className="p-4 sm:p-5 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] space-y-4 animate-fade-in shadow-sm">
          {/* Header Score Row */}
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
            <div>
              <span className="text-[11px] text-[#A1A1AA] uppercase tracking-wider font-medium">
                Conceptual Clarity Score
              </span>
              <div
                className={`text-[24px] sm:text-[28px] font-bold tabular-nums mt-0.5 ${
                  submission.score >= 80
                    ? "text-[#55C98A]"
                    : submission.score >= 60
                    ? "text-[#E8C65A]"
                    : "text-[#E05252]"
                }`}
              >
                {submission.score}%
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSubmission(null)}
                className="px-2.5 py-1.5 rounded-[8px] text-[11px] text-[#A1A1AA] hover:text-[#E5E5E5] bg-[var(--card-bg)] border border-white/[0.06] hover:bg-[var(--card-bg)] transition-colors flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Revise</span>
              </button>
            </div>
          </div>

          {/* Feedback */}
          <div className="p-3 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.06] space-y-1">
            <span className="text-[11px] text-[#579BFF] font-medium uppercase tracking-wider flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> AI Mentor Feedback
            </span>
            <p className="text-[12px] sm:text-[13px] text-[#E5E5E5] leading-relaxed font-normal">
              {submission.clarityFeedback}
            </p>
          </div>

          {/* Strengths & Missing Points */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
            <div className="p-3 rounded-[10px] bg-[#55C98A]/10 border border-[#55C98A]/20 space-y-1.5">
              <span className="text-[11px] font-semibold text-[#55C98A] flex items-center gap-1 uppercase tracking-wider">
                <CheckCircle2 className="w-3.5 h-3.5" /> What You Got Right
              </span>
              <ul className="space-y-1 text-[#E5E5E5] font-normal leading-relaxed">
                {submission.strengths.map((s, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="text-[#55C98A] mt-0.5">•</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-3 rounded-[10px] bg-[#E8C65A]/10 border border-[#E8C65A]/20 space-y-1.5">
              <span className="text-[11px] font-semibold text-[#E8C65A] flex items-center gap-1 uppercase tracking-wider">
                <AlertTriangle className="w-3.5 h-3.5" /> Key Elements to Include
              </span>
              <ul className="space-y-1 text-[#E5E5E5] font-normal leading-relaxed">
                {submission.missingPoints.map((m, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="text-[#E8C65A] mt-0.5">•</span>
                    <span>{m}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Suggested Model Explanation */}
          <div className="p-3.5 rounded-[10px] bg-[var(--card-bg)] border border-white/[0.06] space-y-1 text-[12px] leading-relaxed">
            <span className="text-[#A1A1AA] font-medium flex items-center gap-1.5 text-[11px]">
              <Lightbulb className="w-3.5 h-3.5 text-[#E8C65A]" /> Model Reference Explanation:
            </span>
            <p className="text-[#E5E5E5] font-normal leading-relaxed pt-0.5">
              {submission.suggestedExplanation}
            </p>
          </div>

          {/* Next Button */}
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[#121212] text-[13px] font-medium shadow-sm transition-all duration-200 active:scale-[0.98]"
            >
              <span>{isLastQuestion ? "Finish Assessment" : "Next Question"}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#121212]" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
