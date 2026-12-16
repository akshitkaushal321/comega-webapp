"use client";

import { memo, useState, type ReactNode } from "react";
import {
  FileText,
  FileDown,
  BookmarkPlus,
  Check,
  Layers,
  HelpCircle,
  Sparkles,
  ExternalLink,
  GitBranch,
} from "lucide-react";
import { GeneratedResource } from "@/types";
import { downloadResourcePdf } from "@/lib/pdf/resource-pdf";

interface ResourceCardProps {
  resource: GeneratedResource;
  onPreview: (resource: GeneratedResource) => void;
  onSaveToLibrary: (resource: GeneratedResource) => void;
  isSaved?: boolean;
}

function typeMeta(type: GeneratedResource["type"]): { icon: ReactNode; label: string } {
  const iconClass = "h-4 w-4 shrink-0";
  switch (type) {
    case "pdf":
      return { icon: <FileText className={iconClass} />, label: "PDF Summary" };
    case "quiz":
      return { icon: <HelpCircle className={iconClass} />, label: "Practice Quiz" };
    case "flashcard":
      return { icon: <Layers className={iconClass} />, label: "Flashcards" };
    case "diagram":
      return { icon: <GitBranch className={iconClass} />, label: "Diagram" };
    case "summary":
      return { icon: <Sparkles className={iconClass} />, label: "Quick Summary" };
    default:
      return { icon: <FileText className={iconClass} />, label: "Study Note" };
  }
}

/** Compact pill actions (Preview / Download / Save) in existing neutral tokens. */
const ACTION_CLASS =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12px] font-normal text-[#c9c9ce] transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white active:scale-[0.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white/60 focus-visible:outline-offset-2";

export const ResourceCard = memo(function ResourceCard({
  resource,
  onPreview,
  onSaveToLibrary,
  isSaved = false,
}: ResourceCardProps) {
  const [downloading, setDownloading] = useState(false);
  const { icon, label } = typeMeta(resource.type);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      // Real PDF first; if the engine cannot load (offline), keep the previous
      // Markdown download so the note is never lost.
      const exported = await downloadResourcePdf({
        title: resource.title,
        content: resource.content,
        description: resource.description,
        type: resource.type,
        topics: resource.topics,
        level: resource.level,
      });
      if (exported) return;
      const blob = new Blob([resource.content], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const safeTitle = resource.title.replace(/[\s/\\?%*:|"<>]/g, "_").replace(/\.pdf$/i, "");
      link.download = `${safeTitle}.md`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Download failed:", error);
    } finally {
      window.setTimeout(() => setDownloading(false), 800);
    }
  };

  const meta = [
    label,
    resource.level,
    resource.readMinutes ? `${resource.readMinutes} min read` : null,
    resource.itemCount ? `${resource.itemCount} items` : null,
    resource.pageCount ? `${resource.pageCount} pages` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mt-2.5 flex flex-col gap-3 rounded-[12px] border border-white/[0.08] bg-[var(--card-surface)] p-3.5 shadow-sm transition-colors duration-200 hover:border-white/[0.16] animate-resource-card sm:flex-row sm:items-center">
      <span
        className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-white/[0.08] bg-white/[0.03] text-[#c9c9ce]"
        aria-hidden="true"
      >
        {icon}
      </span>

      <div className="min-w-0 flex-1">
        <h4 className="truncate text-[14px] font-semibold leading-snug text-[#F4F4F5]">
          {resource.title}
        </h4>
        <p className="mt-0.5 truncate text-[12px] text-[#9CA3AF]">{meta}</p>
        {resource.description && (
          <p className="mt-0.5 line-clamp-1 text-[12px] leading-relaxed text-[#71717A]">
            {resource.description}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPreview(resource)}
          className={ACTION_CLASS}
          aria-label={`Preview ${resource.title}`}
        >
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Preview
        </button>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          title="Download as PDF"
          aria-label="Download note as PDF"
          className={ACTION_CLASS}
        >
          <FileDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {downloading ? "Ready..." : "Download"}
        </button>
        <button
          type="button"
          onClick={() => onSaveToLibrary(resource)}
          title={isSaved ? "Saved to Library" : "Save to Library"}
          aria-label={isSaved ? "Saved to Library" : "Save to Library"}
          className={`${ACTION_CLASS} ${
            isSaved ? "border-white/[0.16] bg-white/[0.08] text-white" : ""
          }`}
        >
          {isSaved ? (
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          {isSaved ? "Saved" : "Save"}
        </button>
      </div>
    </div>
  );
});
