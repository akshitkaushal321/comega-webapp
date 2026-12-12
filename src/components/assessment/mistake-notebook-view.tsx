"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Trash2,
  Play,
  FileText,
  Search,
  Flame,
  Check,
} from "lucide-react";
import type { MistakeNotebookItem } from "@/types/assessment";
import {
  toggleMistakeResolved,
  deleteMistakeItem,
  generateMistakesPracticeQuiz,
} from "@/lib/assessment/assessment-service";

interface MistakeNotebookViewProps {
  mistakes: MistakeNotebookItem[];
  onMistakesUpdated?: () => void;
}

export function MistakeNotebookView({ mistakes, onMistakesUpdated }: MistakeNotebookViewProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unresolved" | "resolved">("unresolved");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSubject, setSelectedSubject] = useState<string>("all");

  const subjects = useMemo(() => {
    const list = Array.from(new Set(mistakes.map((m) => m.subjectTitle).filter(Boolean)));
    return list;
  }, [mistakes]);

  const filteredMistakes = useMemo(() => {
    return mistakes.filter((m) => {
      if (filter === "unresolved" && m.resolved) return false;
      if (filter === "resolved" && !m.resolved) return false;
      if (selectedSubject !== "all" && m.subjectTitle !== selectedSubject) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          m.prompt.toLowerCase().includes(q) ||
          m.topic.toLowerCase().includes(q) ||
          m.subjectTitle.toLowerCase().includes(q) ||
          m.rationale.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [mistakes, filter, selectedSubject, searchQuery]);

  const unresolvedCount = mistakes.filter((m) => !m.resolved).length;
  const repeatedCount = mistakes.filter((m) => m.repeatedCount > 1).length;

  const handleToggleResolve = (id: string) => {
    toggleMistakeResolved(id);
    onMistakesUpdated?.();
  };

  const handleDelete = (id: string) => {
    deleteMistakeItem(id);
    onMistakesUpdated?.();
  };

  const handleStartMistakesQuiz = () => {
    const quiz = generateMistakesPracticeQuiz(selectedSubject !== "all" ? selectedSubject : undefined);
    if (quiz) {
      router.push(`/assessment/${quiz.assessment.id}`);
    }
  };

  return (
    <div className="space-y-5 font-sans">
      {/* ── Summary Metrics Bar ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-[12px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm">
          <span className="text-[11px] text-[#A1A1AA] uppercase tracking-wider font-medium">Total Tracked</span>
          <div className="text-[22px] sm:text-[24px] font-bold text-[#E5E5E5] mt-1 tabular-nums">
            {mistakes.length}
          </div>
          <span className="text-[11px] text-[#71717A] mt-0.5 block">Across all quiz attempts</span>
        </div>

        <div className="p-4 rounded-[12px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm">
          <span className="text-[11px] text-[#A1A1AA] uppercase tracking-wider font-medium">To Review</span>
          <div className="text-[22px] sm:text-[24px] font-bold text-[#E05252] mt-1 tabular-nums">
            {unresolvedCount}
          </div>
          <span className="text-[11px] text-[#71717A] mt-0.5 block">Unresolved errors</span>
        </div>

        <div className="p-4 rounded-[12px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm">
          <span className="text-[11px] text-[#A1A1AA] uppercase tracking-wider font-medium">Repeated Mistakes</span>
          <div className="text-[22px] sm:text-[24px] font-bold text-[#E8C65A] mt-1 tabular-nums">
            {repeatedCount}
          </div>
          <span className="text-[11px] text-[#71717A] mt-0.5 block">Missed multiple times</span>
        </div>

        <div className="p-4 rounded-[12px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] shadow-sm flex flex-col justify-between">
          <div>
            <span className="text-[11px] text-[#A1A1AA] uppercase tracking-wider font-medium">Targeted Drill</span>
            <div className="text-[13px] font-medium text-[#E5E5E5] mt-1 truncate">
              {unresolvedCount > 0 ? `${unresolvedCount} questions ready` : "All caught up!"}
            </div>
          </div>
          <button
            type="button"
            onClick={handleStartMistakesQuiz}
            disabled={unresolvedCount === 0}
            className="mt-2 w-full py-1.5 px-2.5 rounded-[8px] bg-[#E5E5E5] hover:bg-white disabled:opacity-40 text-[#121212] text-[12px] font-medium flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-[0.98]"
          >
            <Play className="w-3 h-3 fill-[#121212]" />
            <span>Practice Mistakes</span>
          </button>
        </div>
      </div>

      {/* ── Filters & Search ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-1 p-0.5 rounded-[10px] bg-[var(--card-surface)] border border-white/[0.08] w-fit">
          <button
            type="button"
            onClick={() => setFilter("unresolved")}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition-all ${
              filter === "unresolved"
                ? "bg-[var(--card-surface)] text-[#E5E5E5] shadow-sm"
                : "text-[#A1A1AA] hover:text-[#E5E5E5]"
            }`}
          >
            Needs Review ({unresolvedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter("resolved")}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition-all ${
              filter === "resolved"
                ? "bg-[var(--card-surface)] text-[#E5E5E5] shadow-sm"
                : "text-[#A1A1AA] hover:text-[#E5E5E5]"
            }`}
          >
            Mastered ({mistakes.length - unresolvedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition-all ${
              filter === "all"
                ? "bg-[var(--card-surface)] text-[#E5E5E5] shadow-sm"
                : "text-[#A1A1AA] hover:text-[#E5E5E5]"
            }`}
          >
            All ({mistakes.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subjects.length > 0 && (
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="px-2.5 py-1.5 rounded-[10px] bg-[#141414] border border-white/[0.08] text-[12px] text-[#E5E5E5] focus:outline-none focus:border-white/20"
            >
              <option value="all">All Subjects</option>
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search mistakes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-[10px] bg-[#141414] border border-white/[0.08] text-[12px] text-[#E5E5E5] placeholder:text-[#71717A] focus:outline-none focus:border-white/20 w-full sm:w-48"
            />
          </div>
        </div>
      </div>

      {/* ── Mistake Cards List ── */}
      {filteredMistakes.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border border-white/[0.08] text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mx-auto text-[#71717A]">
            <CheckCircle2 className="w-5 h-5 text-[#55C98A]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-[14px] font-medium text-[#E5E5E5]">
              {filter === "resolved" ? "No resolved mistakes yet" : "No active mistakes!"}
            </h3>
            <p className="text-[12px] text-[#A1A1AA] max-w-sm mx-auto font-normal leading-relaxed">
              {filter === "resolved"
                ? "Once you review and conquer mistakes, mark them as mastered to view them here."
                : "Questions answered incorrectly during quizzes automatically appear here for review."}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMistakes.map((item) => {
            const wrongChoiceText = item.choices?.[item.userChoice] ?? "Selected choice";
            const rightChoiceText = item.choices?.[item.answerKey] ?? "Correct choice";
            const isMisconception = item.confidence === "high";

            return (
              <div
                key={item.id}
                className={`p-4 sm:p-5 rounded-[14px] bg-[var(--card-bg)] backdrop-blur-md border transition-all duration-200 space-y-3 ${
                  item.resolved
                    ? "border-white/[0.04] opacity-65 hover:opacity-100"
                    : "border-white/[0.08] hover:border-white/[0.16] shadow-sm"
                }`}
              >
                {/* Header row: Topic, Subject, Badges, Actions */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-[5px] bg-[#579BFF]/10 text-[#579BFF] border border-[#579BFF]/20">
                      {item.topic}
                    </span>
                    <span className="text-[11px] text-[#A1A1AA] font-medium">{item.subjectTitle}</span>

                    {item.repeatedCount > 1 && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-[5px] bg-[#E05252]/10 text-[#E05252] border border-[#E05252]/20">
                        <Flame className="w-2.5 h-2.5" />
                        Missed {item.repeatedCount}x
                      </span>
                    )}

                    {isMisconception && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-[5px] bg-[#E8C65A]/10 text-[#E8C65A] border border-[#E8C65A]/20">
                        High-Confidence Misconception
                      </span>
                    )}

                    {item.resolved && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-[5px] bg-[#55C98A]/10 text-[#55C98A] border border-[#55C98A]/20">
                        <Check className="w-2.5 h-2.5" />
                        Mastered
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleResolve(item.id)}
                      className={`px-2.5 py-1 rounded-[7px] text-[11px] font-medium transition-all flex items-center gap-1 border ${
                        item.resolved
                          ? "bg-white/[0.04] border-white/[0.08] text-[#A1A1AA] hover:text-[#E5E5E5]"
                          : "bg-[#55C98A]/10 border-[#55C98A]/20 text-[#55C98A] hover:bg-[#55C98A]/20"
                      }`}
                      title={item.resolved ? "Re-open mistake" : "Mark as mastered"}
                    >
                      <Check className="w-3 h-3" />
                      <span>{item.resolved ? "Reopen" : "Mastered"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-[7px] text-[#71717A] hover:text-[#E05252] hover:bg-white/[0.04] transition-colors"
                      title="Remove from notebook"
                      aria-label="Remove mistake"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Question Prompt */}
                <h4 className="text-[14px] sm:text-[15px] font-medium text-[#E5E5E5] leading-relaxed">
                  {item.prompt}
                </h4>

                {/* Answer comparison */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
                  <div className="p-2.5 rounded-[8px] bg-[#E05252]/10 border border-[#E05252]/20 space-y-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#E05252] block">
                      Your Answer (Incorrect)
                    </span>
                    <span className="text-[#E5E5E5] leading-snug">{wrongChoiceText}</span>
                  </div>

                  <div className="p-2.5 rounded-[8px] bg-[#55C98A]/10 border border-[#55C98A]/20 space-y-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#55C98A] block">
                      Correct Answer
                    </span>
                    <span className="text-[#E5E5E5] leading-snug">{rightChoiceText}</span>
                  </div>
                </div>

                {/* Rationale & Source Note */}
                <div className="p-3 rounded-[9px] bg-[var(--card-surface)] border border-white/[0.06] space-y-1 text-[12px] text-[#A1A1AA] leading-relaxed">
                  <span className="text-[#E5E5E5] font-medium block">Explanation & Key Takeaway:</span>
                  <p className="font-normal">{item.rationale}</p>
                  {item.sourcePageLocator && (
                    <div className="pt-1 flex items-center gap-1.5 text-[#579BFF] text-[11px]">
                      <FileText className="w-3 h-3" />
                      <span>Reference: {item.sourcePageLocator}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
