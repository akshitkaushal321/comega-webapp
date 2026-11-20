"use client";

import { memo } from "react";
import { X, FileDown, BookmarkPlus, Check, Sparkles } from "lucide-react";
import { GeneratedResource } from "@/types";

interface ResourcePreviewModalProps {
  resource: GeneratedResource | null;
  onClose: () => void;
  onSaveToLibrary: (resource: GeneratedResource) => void;
  isSaved?: boolean;
}

export const ResourcePreviewModal = memo(function ResourcePreviewModal({
  resource,
  onClose,
  onSaveToLibrary,
  isSaved = false,
}: ResourcePreviewModalProps) {
  if (!resource) return null;

  const isPdf = resource.type === "pdf";

  const handleDownload = () => {
    try {
      const blob = new Blob([resource.content], { type: "text/markdown;charset=utf-8" });
      const filename = `${resource.title.replace(/[\s/\\?%*:|"<>]/g, "_").replace(/\.pdf$/i, "")}.md`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error("Download failed:", e);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in font-sans"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative w-full max-w-lg max-h-[85vh] bg-[#181818] border border-white/[0.1] rounded-[14px] overflow-hidden flex flex-col shadow-2xl animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#579BFF] shrink-0" />
            <div>
              <h3 className="text-[14px] font-semibold text-[#E5E5E5] leading-tight">
                {resource.title}
              </h3>
              <p className="text-[11px] text-[#A1A1AA] capitalize">
                Type: {resource.type}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-7 h-7 rounded-[7px] bg-white/[0.04] text-[#A1A1AA] hover:text-white flex items-center justify-center transition-colors"
            aria-label="Close Preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Viewer */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 font-sans text-xs text-[#E5E7EB] leading-relaxed whitespace-pre-wrap select-text">
          <div className="p-3.5 rounded-[10px] bg-black/30 border border-white/[0.06] font-mono text-[11px] text-[#D1D5DB] leading-relaxed">
            {resource.content}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-3.5 border-t border-white/[0.08] flex items-center justify-between gap-3 bg-white/[0.02]">
          <div className="text-[11px] text-[#71717A]">
            Generated from your study materials
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDownload}
              className="py-1.5 px-3 rounded-[8px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5 text-[#579BFF]" />
              <span>{isPdf ? "Download content" : "Download"}</span>
            </button>

            <button
              onClick={() => onSaveToLibrary(resource)}
              disabled={isSaved}
              className={`py-1.5 px-3 rounded-[8px] text-xs font-medium flex items-center gap-1.5 transition-colors ${
                isSaved
                  ? "bg-[#55C98A]/15 text-[#55C98A] border border-[#55C98A]/30 opacity-90 cursor-default"
                  : "bg-[#E5E5E5] hover:bg-white text-[#121212] font-semibold shadow-sm active:scale-95"
              }`}
            >
              {isSaved ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#55C98A]" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save to Library</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
