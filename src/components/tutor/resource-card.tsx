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
  Clock3,
  ExternalLink,
  GitBranch,
} from "lucide-react";
import { GeneratedResource } from "@/types";

interface ResourceCardProps {
  resource: GeneratedResource;
  onPreview: (resource: GeneratedResource) => void;
  onSaveToLibrary: (resource: GeneratedResource) => void;
  isSaved?: boolean;
}

interface TypeStyle {
  icon: ReactNode;
  label: string;
  badge: string;
  accent: string;
}

function typeStyle(type: GeneratedResource["type"]): TypeStyle {
  const iconClass = "h-3.5 w-3.5 shrink-0";
  switch (type) {
    case "pdf":
      return {
        icon: <FileText className={iconClass} />,
        label: "PDF Summary",
        badge: "bg-rose-500/10 text-[#F87171] border-rose-500/20",
        accent: "bg-rose-400",
      };
    case "quiz":
      return {
        icon: <HelpCircle className={iconClass} />,
        label: "Practice Quiz",
        badge: "bg-emerald-500/10 text-[#34D399] border-emerald-500/20",
        accent: "bg-emerald-400",
      };
    case "flashcard":
      return {
        icon: <Layers className={iconClass} />,
        label: "Flashcards",
        badge: "bg-sky-500/10 text-[#7DD3FC] border-sky-500/20",
        accent: "bg-sky-400",
      };
    case "diagram":
      return {
        icon: <GitBranch className={iconClass} />,
        label: "Diagram",
        badge: "bg-violet-500/10 text-[#C4B5FD] border-violet-500/20",
        accent: "bg-violet-400",
      };
    case "summary":
      return {
        icon: <Sparkles className={iconClass} />,
        label: "Quick Summary",
        badge: "bg-[#579BFF]/10 text-[#8FC0FF] border-[#579BFF]/20",
        accent: "bg-[#8FC0FF]",
      };
    default:
      return {
        icon: <FileText className={iconClass} />,
        label: "Study Note",
        badge: "bg-amber-500/10 text-[#FBBF24] border-amber-500/20",
        accent: "bg-amber-400",
      };
  }
}

/** Shared pill styling for the three equal-width card actions. */
const ACTION_CLASS =
  "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.03] px-2 text-[11.5px] font-medium text-[#C4C4CA] transition-all duration-200 hover:border-white/20 hover:bg-white/[0.08] hover:text-white active:scale-[0.98] disabled:opacity-50";

export const ResourceCard = memo(function ResourceCard({
  resource,
  onPreview,
  onSaveToLibrary,
  isSaved = false,
}: ResourceCardProps) {
  const [downloading, setDownloading] = useState(false);
  const style = typeStyle(resource.type);

  const handleDownload = () => {
    setDownloading(true);
    try {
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
    resource.level,
    resource.readMinutes ? `${resource.readMinutes} min read` : null,
    resource.itemCount ? `${resource.itemCount} items` : null,
    resource.pageCount ? `${resource.pageCount} pages` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="group relative mt-2.5 overflow-hidden rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.04] hover:shadow-lg hover:shadow-black/20 animate-resource-card">
      <span className={`absolute left-0 top-4 h-8 w-[3px] rounded-r-full ${style.accent} opacity-70`} aria-hidden="true" />

      {/* Header — icon sits inside the type badge, like the new layout. */}
      <div className="min-w-0 pl-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-[3px] text-[10px] font-semibold ${style.badge}`}>
            {style.icon}
            {style.label}
          </span>
          {meta.map((item) => (
            <span key={item} className="inline-flex items-center gap-1 text-[10px] text-[#8E8E9E]">
              {item.includes("min") && <Clock3 className="h-3 w-3" aria-hidden="true" />}
              {item}
            </span>
          ))}
        </div>
        <h4 className="mt-1.5 text-[14px] font-semibold leading-snug text-[#F4F4F5]">
          {resource.title}
        </h4>
        <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[#A1A1AA]">
          {resource.description}
        </p>
      </div>

      {/* Topic chips */}
      {resource.topics && resource.topics.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 pl-1.5">
          {resource.topics.map((topic) => (
            <span
              key={topic}
              className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2 py-[3px] text-[10px] text-[#C4C4CA]"
            >
              {topic}
            </span>
          ))}
        </div>
      )}

      {/* Three equal labelled pill actions: Preview / Download / Save */}
      <div className="mt-3 flex items-center gap-2 border-t border-white/[0.07] pt-3">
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
          title="Download as Markdown"
          aria-label="Download note"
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
            isSaved ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-400" : ""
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
