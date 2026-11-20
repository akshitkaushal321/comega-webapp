"use client";

import { memo, useState } from "react";
import {
  FileText,
  FileDown,
  ExternalLink,
  BookmarkPlus,
  Check,
  Layers,
  HelpCircle,
  Sparkles,
} from "lucide-react";
import { GeneratedResource } from "@/types";

interface ResourceCardProps {
  resource: GeneratedResource;
  onPreview: (resource: GeneratedResource) => void;
  onSaveToLibrary: (resource: GeneratedResource) => void;
  isSaved?: boolean;
}

export const ResourceCard = memo(function ResourceCard({
  resource,
  onPreview,
  onSaveToLibrary,
  isSaved = false,
}: ResourceCardProps) {
  const [downloading, setDownloading] = useState(false);

  const getBadgeAndIcon = () => {
    switch (resource.type) {
      case "pdf":
        return {
          icon: <FileText className="w-4 h-4 text-[#F87171]" />,
          label: "PDF Summary",
          color: "bg-rose-500/10 text-[#F87171] border-rose-500/20",
        };
      case "quiz":
        return {
          icon: <HelpCircle className="w-4 h-4 text-[#34D399]" />,
          label: "Practice Quiz",
          color: "bg-emerald-500/10 text-[#34D399] border-emerald-500/20",
        };
      case "flashcard":
        return {
          icon: <Layers className="w-4 h-4 text-[#60A5FA]" />,
          label: "Flashcards",
          color: "bg-blue-500/10 text-[#60A5FA] border-blue-500/20",
        };
      case "summary":
        return {
          icon: <Sparkles className="w-4 h-4 text-[#D4D4D8]" />,
          label: "Quick Summary",
          color: "bg-zinc-500/10 text-[#D4D4D8] border-zinc-400/20",
        };
      default:
        return {
          icon: <FileText className="w-4 h-4 text-[#FBBF24]" />,
          label: "Study Note",
          color: "bg-amber-500/10 text-[#FBBF24] border-amber-500/20",
        };
    }
  };

  const { icon, label, color } = getBadgeAndIcon();

  // Download the generated study content as Markdown. PDF binary generation is
  // temporarily disabled; uploaded PDFs remain downloadable from the Library.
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
    } catch (e) {
      console.error("Download failed:", e);
    } finally {
      setTimeout(() => setDownloading(false), 800);
    }
  };

  return (
    <div className="mt-2.5 p-3 rounded-[10px] bg-white/[0.03] border border-white/[0.08] hover:border-white/20 transition-all duration-200 hover:-translate-y-0.5 space-y-2.5 shadow-sm hover:shadow-md hover:shadow-black/20 animate-resource-card">
      {/* Header: Type Badge & Counts */}
      <div className="flex items-center justify-between">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[10px] font-medium border ${color}`}
        >
          {icon}
          {label}
        </span>
        {resource.pageCount && (
          <span className="text-[10px] text-[#9CA3AF] font-light">
            {resource.pageCount} Pages
          </span>
        )}
        {resource.itemCount && (
          <span className="text-[10px] text-[#9CA3AF] font-light">
            {resource.itemCount} Items
          </span>
        )}
      </div>

      {/* Title & Short Description */}
      <div>
        <h4 className="text-[12px] font-semibold text-white leading-tight">
          {resource.title}
        </h4>
        <p className="text-[11px] text-[#9CA3AF] mt-1 line-clamp-2 leading-relaxed font-light">
          {resource.description}
        </p>
      </div>

      {/* Available Actions: Preview, Download, Save to Library */}
      <div className="flex items-center gap-2 pt-1 border-t border-white/[0.06]">
        <button
          onClick={() => onPreview(resource)}
          className="flex-1 py-1 px-2.5 rounded-[6px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[10px] font-medium text-white flex items-center justify-center gap-1.5 transition-colors"
        >
          <ExternalLink className="w-3 h-3 text-[#D4D4D8]" />
          <span>Preview</span>
        </button>

        <button
          onClick={handleDownload}
          disabled={downloading}
          className="flex-1 py-1 px-2.5 rounded-[6px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[10px] font-medium text-white flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <FileDown className="w-3 h-3 text-[#60A5FA]" />
          <span>{downloading ? "Ready..." : "Download"}</span>
        </button>

        <button
          onClick={() => onSaveToLibrary(resource)}
          className={`flex-1 py-1 px-2.5 rounded-[6px] border text-[10px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
            isSaved
              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
              : "bg-zinc-500/10 hover:bg-zinc-400/20 text-[#D4D4D8] border-zinc-400/20"
          }`}
        >
          {isSaved ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span>Saved</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="w-3 h-3" />
              <span>Save</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
});
