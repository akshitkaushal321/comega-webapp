"use client";

import { memo, useState } from "react";
import { X, FileDown, BookmarkPlus, Check, Sparkles, Clock3, Copy } from "lucide-react";
import { GeneratedResource } from "@/types";
import { MarkdownRenderer } from "./markdown-renderer";
import { downloadResourcePdf } from "@/lib/pdf/resource-pdf";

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
  const [copied, setCopied] = useState(false);
  if (!resource) return null;

  const handleDownload = async () => {
    try {
      const exported = await downloadResourcePdf({
        title: resource.title,
        content: resource.content,
        description: resource.description,
        type: resource.type,
        topics: resource.topics,
        level: resource.level,
      });
      if (exported) return;
      handleMarkdown();
    } catch (error) {
      console.error("Download failed:", error);
    }
  };

  const handleMarkdown = () => {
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
    } catch (error) {
      console.error("Download failed:", error);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(resource.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard access is optional; the content stays selectable.
    }
  };

  const meta = [
    resource.level,
    resource.readMinutes ? `${resource.readMinutes} min read` : null,
  ].filter(Boolean) as string[];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in font-sans"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Study material preview"
    >
      <div
        className="relative flex max-h-[88dvh] w-full max-w-[680px] flex-col overflow-hidden rounded-[18px] border border-white/[0.12] bg-[#161618] shadow-2xl shadow-black/70 animate-modal-in"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] bg-white/[0.02] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border border-[#EE217F]/25 bg-[#EE217F]/12 text-[#FF8FB8]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-[14px] font-semibold text-[#F4F4F5] sm:text-[15px]">
                  {resource.title}
                </h3>
                <span className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#A1A1AA]">
                  {resource.type}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] text-[#8E8E9E]">
                {meta.map((item) => (
                  <span key={item} className="inline-flex items-center gap-1">
                    {item.includes("min") && <Clock3 className="h-3 w-3" aria-hidden="true" />}
                    {item}
                  </span>
                ))}
                <span>Generated from your study context</span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close preview"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] text-[#A1A1AA] transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="rounded-[12px] border border-white/[0.07] bg-black/25 p-4 sm:p-5 text-[14px] leading-[1.7]">
            <MarkdownRenderer content={resource.content} />
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-white/[0.02] px-4 py-3 sm:px-5">
          <button
            onClick={handleCopy}
            className="inline-flex h-9 items-center gap-1.5 rounded-[9px] px-2 text-[11px] text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#55C98A]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={handleDownload}
              className="inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-white/[0.1] bg-white/[0.04] px-3 text-[11.5px] font-medium text-[#E5E7EB] transition-colors hover:bg-white/[0.08]"
            >
              <FileDown className="h-3.5 w-3.5 text-[#FF8FB8]" aria-hidden="true" />
              Download PDF
            </button>
            <button
              onClick={handleMarkdown}
              title="Download as Markdown"
              className="text-[11px] text-[#71717A] underline underline-offset-2 transition-colors hover:text-[#D4D4D8]"
            >
              Markdown
            </button>
            <button
              onClick={() => onSaveToLibrary(resource)}
              disabled={isSaved}
              className={`inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3 text-[11.5px] font-semibold transition-all active:scale-[0.98] ${
                isSaved
                  ? "cursor-default border border-[#55C98A]/30 bg-[#55C98A]/15 text-[#55C98A]"
                  : "bg-[#E5E5E5] text-[#121212] hover:bg-white"
              }`}
            >
              {isSaved ? <Check className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
              {isSaved ? "Saved" : "Save to Library"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
