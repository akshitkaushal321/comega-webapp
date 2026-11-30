"use client";

import { memo, useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { X, BotMessageSquare, Sparkles, Copy, Check } from "lucide-react";
import { StudyOutput } from "@/types";
import { MarkdownRenderer } from "@/components/tutor/markdown-renderer";
import { hasPendingChartBlock, parseChartSpecs } from "@/lib/ai/chart-parser";

interface NotePreviewModalProps {
  note: StudyOutput | null;
  onClose: () => void;
}

export const NotePreviewModal = memo(function NotePreviewModal({
  note,
  onClose,
}: NotePreviewModalProps) {
  const [copied, setCopied] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [activeNote, setActiveNote] = useState<StudyOutput | null>(note);

  // Sync active note when prop changes
  useEffect(() => {
    if (note) {
      setActiveNote(note);
      setIsClosing(false);
    }
  }, [note]);

  const handleClose = useCallback(() => {
    setIsClosing(true);
    const timer = setTimeout(() => {
      setIsClosing(false);
      setActiveNote(null);
      onClose();
    }, 200);
    return () => clearTimeout(timer);
  }, [onClose]);

  // Handle Escape key
  useEffect(() => {
    if (!note && !isClosing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [note, isClosing, handleClose]);

  // Body scroll lock
  useEffect(() => {
    if (!note && !isClosing) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [note, isClosing]);

  if (!note && !isClosing) return null;
  const currentNote = note || activeNote;
  if (!currentNote) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${currentNote.title}\n\n${currentNote.content}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error("Copy failed:", e);
    }
  };

  const getBadgeColor = (type: string) => {
    switch (type.toLowerCase()) {
      case "summary":
        return "bg-[#579BFF]/10 text-[#579BFF] border-[#579BFF]/20";
      case "note":
        return "bg-[#E8C65A]/10 text-[#E8C65A] border-[#E8C65A]/20";
      case "quiz":
      case "flashcard":
        return "bg-[#55C98A]/10 text-[#55C98A] border-[#55C98A]/20";
      default:
        return "bg-[#A78BFA]/10 text-[#A78BFA] border-[#A78BFA]/20";
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm font-sans ${
        isClosing ? "animate-backdrop-out" : "animate-backdrop-in"
      }`}
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="note-preview-title"
    >
      <div
        className={`relative w-full max-w-lg bg-[#181818] border border-[#262626] rounded-[10px] overflow-hidden flex flex-col shadow-2xl ${
          isClosing ? "animate-modal-out" : "animate-modal-in"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[#242424] flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0 pr-2">
            <span
              className={`text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[5px] border ${getBadgeColor(
                currentNote.type
              )}`}
            >
              {currentNote.type}
            </span>
            <span className="text-[12px] text-[#737373] flex items-center gap-1 font-normal">
              <Sparkles className="w-3 h-3 text-[#E8C65A]" /> AI Generated
            </span>
          </div>

          <button
            onClick={handleClose}
            className="w-7 h-7 rounded-[7px] bg-white/[0.04] text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors shrink-0"
            aria-label="Close Preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-3.5 max-h-[60vh] overflow-y-auto">
          <h2
            id="note-preview-title"
            className="text-[16px] sm:text-[17px] font-semibold text-[#E5E5E5] leading-snug"
          >
            {currentNote.title}
          </h2>

          <div className="p-4 rounded-[10px] bg-[#161616] border border-[#242424] text-[13px] sm:text-[14px] text-[#D1D5DB] leading-relaxed font-normal">
            {parseChartSpecs(currentNote.content).length > 0 || hasPendingChartBlock(currentNote.content) ? (
              <MarkdownRenderer content={currentNote.content} />
            ) : (
              <div className="whitespace-pre-wrap">{currentNote.content}</div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-3.5 border-t border-[#242424] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-[13px] font-medium transition-all duration-200 active:scale-95 ${
              copied
                ? "bg-[#55C98A]/10 border-[#55C98A]/30 text-[#55C98A]"
                : "bg-white/[0.04] hover:bg-white/[0.08] border-[#282828] text-[#E5E5E5]"
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#55C98A] animate-checkmark-pop" />
                <span>Copied to Clipboard</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#9CA3AF] transition-transform duration-200" />
                <span>Copy Content</span>
              </>
            )}
          </button>

          <Link
            href="/tutor"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[13px] font-medium text-[#121212] shadow-sm transition-all active:scale-95"
          >
            <BotMessageSquare className="w-3.5 h-3.5 text-[#121212]" />
            <span>Study in Tutor</span>
          </Link>
        </div>
      </div>
    </div>
  );
});
