"use client";

import { useState } from "react";
import { ChevronDown, ExternalLink, Globe2 } from "lucide-react";
import type { ExternalSource } from "@/types/research";

interface SourceReferencesProps {
  sources: ExternalSource[];
}

/**
 * ChatGPT-style source disclosure: a compact pill with stacked website
 * favicons and a count; expanding it reveals full reference cards with
 * title, domain, snippet and a direct link.
 */
export function SourceReferences({ sources }: SourceReferencesProps) {
  const [open, setOpen] = useState(false);
  if (!sources?.length) return null;

  const visible = sources.slice(0, 4);

  return (
    <div className="mb-3 animate-fade-in">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="group inline-flex items-center gap-2 rounded-full border border-white/[0.10] bg-white/[0.03] py-1 pl-1.5 pr-2.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:border-white/20 hover:bg-white/[0.06]"
      >
        <span className="flex -space-x-1.5">
          {visible.map((source) => (
            <img
              key={source.id}
              src={source.favicon}
              alt=""
              aria-hidden="true"
              className="h-[18px] w-[18px] rounded-full border border-[#171719] bg-[#262629] object-contain p-[2px]"
              onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
            />
          ))}
        </span>
        <Globe2 className="h-3.5 w-3.5 text-[#8E8E9E]" aria-hidden="true" />
        <span>{sources.length} source{sources.length === 1 ? "" : "s"}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-[#8E8E9E] transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {sources.map((source) => (
            <a
              key={source.id}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex min-w-0 flex-col gap-1.5 rounded-[10px] border border-white/[0.08] bg-white/[0.02] p-3 transition-colors hover:border-[#579BFF]/30 hover:bg-white/[0.05]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] bg-[#579BFF]/15 text-[10px] font-bold text-[#8FC0FF]">
                  {source.id}
                </span>
                <img
                  src={source.favicon}
                  alt=""
                  aria-hidden="true"
                  className="h-[15px] w-[15px] shrink-0 rounded-[3px]"
                  onError={(event) => { event.currentTarget.style.display = "none"; }}
                />
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#E5E7EB] group-hover:text-white">
                  {source.title}
                </span>
                <ExternalLink className="h-3 w-3 shrink-0 text-[#6B7280] group-hover:text-[#8FC0FF]" aria-hidden="true" />
              </div>
              <p className="line-clamp-2 pl-[26px] text-[11px] leading-snug text-[#9CA3AF]">
                {source.snippet}
              </p>
              <span className="truncate pl-[26px] text-[10px] text-[#6B7280]">
                {source.domain}{source.publishedDate ? ` · ${source.publishedDate}` : ""}
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
