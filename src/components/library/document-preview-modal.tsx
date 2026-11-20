"use client";

import { memo, useState, useEffect, useCallback } from "react";
import {
  X,
  FileText,
  FileCode,
  Download,
  Calendar,
  Layers,
  Check,
  BotMessageSquare,
} from "lucide-react";
import Link from "next/link";
import { StudyDocument, Subject } from "@/types";
import { formatFileSize } from "@/lib/subject-store";

function getFileIcon(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) {
    return <FileText className="w-4 h-4 text-[#E05252]" />;
  }
  if (lower.endsWith(".docx") || lower.endsWith(".doc")) {
    return <FileText className="w-4 h-4 text-[#579BFF]" />;
  }
  if (lower.endsWith(".pptx") || lower.endsWith(".ppt")) {
    return <FileText className="w-4 h-4 text-[#D97757]" />;
  }
  return <FileCode className="w-4 h-4 text-[#55C98A]" />;
}

interface DocumentPreviewModalProps {
  document: StudyDocument | null;
  subject?: Subject;
  onClose: () => void;
}

export const DocumentPreviewModal = memo(function DocumentPreviewModal({
  document: doc,
  subject,
  onClose,
}: DocumentPreviewModalProps) {
  const [downloaded, setDownloaded] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [activeDoc, setActiveDoc] = useState<StudyDocument | null>(doc);

  // Sync active doc when prop changes
  useEffect(() => {
    if (doc) {
      setActiveDoc(doc);
      setIsClosing(false);
    }
  }, [doc]);

  const handleClose = useCallback(() => {
    setIsClosing(true);
    const timer = setTimeout(() => {
      setIsClosing(false);
      setActiveDoc(null);
      onClose();
    }, 200);
    return () => clearTimeout(timer);
  }, [onClose]);

  // Handle Escape key
  useEffect(() => {
    if (!doc && !isClosing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [doc, isClosing, handleClose]);

  // Body scroll lock
  useEffect(() => {
    if (!doc && !isClosing) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [doc, isClosing]);

  if (!doc && !isClosing) return null;
  const currentDoc = doc || activeDoc;
  if (!currentDoc) return null;

  const handleDownload = () => {
    try {
      if (currentDoc.fileUrl) {
        window.open(currentDoc.fileUrl, "_blank");
        setDownloaded(true);
        setTimeout(() => setDownloaded(false), 2000);
        return;
      }

      const isPdf =
        currentDoc.filename.toLowerCase().endsWith(".pdf") ||
        currentDoc.mimeType === "application/pdf";

      const fileContent = currentDoc.content;
      if (!fileContent) return;

      const blob = new Blob([fileContent], {
        type: isPdf ? "text/plain;charset=utf-8" : `${currentDoc.mimeType || "text/markdown"};charset=utf-8`,
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = isPdf ? currentDoc.filename.replace(/\.pdf$/i, ".txt") : currentDoc.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2000);
    } catch (e) {
      console.error("Download failed:", e);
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
      aria-labelledby="doc-preview-title"
    >
      <div
        className={`relative w-full max-w-lg bg-[#181818] border border-white/[0.1] rounded-[14px] overflow-hidden flex flex-col shadow-2xl ${
          isClosing ? "animate-modal-out" : "animate-modal-in"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-2.5 min-w-0 pr-2">
            <div className="w-8 h-8 rounded-[8px] bg-white/[0.04] flex items-center justify-center shrink-0 border border-white/[0.08]">
              {getFileIcon(currentDoc.filename)}
            </div>
            <div className="min-w-0">
              <h2
                id="doc-preview-title"
                className="text-[15px] sm:text-[16px] font-semibold text-[#E5E5E5] leading-tight truncate"
              >
                {currentDoc.filename}
              </h2>
              <p className="text-[12px] text-[#A1A1AA] mt-0.5 truncate font-normal">
                {subject?.title ? subject.title : "Study Material"}
              </p>
            </div>
          </div>

          <button
            onClick={handleClose}
            className="w-7 h-7 rounded-[7px] bg-white/[0.04] text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors shrink-0"
            aria-label="Close Preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-3.5 text-xs text-[#E5E7EB] max-h-[70vh] overflow-y-auto">
          {/* Metadata Grid */}
          <div className="grid grid-cols-2 gap-2.5 p-3.5 rounded-[10px] bg-[#141414] border border-white/[0.06]">
            <div>
              <span className="text-[11px] text-[#71717A] block font-normal">File Size</span>
              <span className="text-[13px] sm:text-[14px] font-medium text-[#E5E5E5] mt-0.5 block">
                {formatFileSize(currentDoc.fileSize)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#71717A] block font-normal">Page Count</span>
              <span className="text-[13px] sm:text-[14px] font-medium text-[#E5E5E5] mt-0.5 block">
                {currentDoc.pageCount ? `${currentDoc.pageCount} Pages` : "Document File"}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#71717A] block font-normal">Indexed Status</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#55C98A] bg-[#55C98A]/10 px-2 py-0.5 rounded-[5px] border border-[#55C98A]/20 mt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#55C98A]" /> Ready for AI Tutor
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#71717A] block font-normal">Uploaded Date</span>
              <span className="text-[12px] text-[#A1A1AA] flex items-center gap-1 mt-1 font-normal">
                <Calendar className="w-3 h-3 text-[#579BFF]" />
                {new Date(currentDoc.createdAt).toLocaleDateString()}
              </span>
            </div>
          </div>

          {/* Document Content View if available */}
          {currentDoc.content && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-[#A1A1AA] uppercase tracking-wider block">
                Document Content
              </span>
              <div className="p-3.5 rounded-[10px] bg-[#141414] border border-white/[0.06] max-h-48 overflow-y-auto text-[12px] text-[#D1D5DB] leading-relaxed whitespace-pre-wrap font-mono select-text">
                {currentDoc.content}
              </div>
            </div>
          )}

          {/* Quick Study Summary Card */}
          <div className="p-3.5 rounded-[10px] bg-[#141414] border border-white/[0.06] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[#579BFF] text-[12px] sm:text-[13px] font-semibold">
              <Layers className="w-3.5 h-3.5" />
              <span>AI Study Ready</span>
            </div>
            <p className="text-[12px] text-[#A1A1AA] leading-relaxed font-normal">
              Indexed and connected to your AI Tutor. You can ask questions, generate practice quizzes, or review key concepts directly from this material.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-3.5 border-t border-white/[0.08] flex items-center justify-between gap-2 bg-white/[0.02]">
          <button
            type="button"
            onClick={handleDownload}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border text-[13px] font-medium transition-all duration-200 active:scale-95 ${
              downloaded
                ? "bg-[#55C98A]/10 border-[#55C98A]/30 text-[#55C98A]"
                : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-[#E5E5E5]"
            }`}
          >
            {downloaded ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#55C98A] animate-checkmark-pop" />
                <span>Downloaded</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-[#A1A1AA]" />
                <span>Download File</span>
              </>
            )}
          </button>

          <Link
            href="/tutor"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#E5E5E5] hover:bg-white text-[13px] font-medium text-[#121212] shadow-sm transition-all active:scale-95"
          >
            <BotMessageSquare className="w-3.5 h-3.5 text-[#121212]" />
            <span>Study in Tutor</span>
          </Link>
        </div>
      </div>
    </div>
  );
});
