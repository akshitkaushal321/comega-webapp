"use client";

import { ExternalLink, Globe2 } from "lucide-react";
import type { ExternalSource } from "@/types/research";

interface SourceBarProps {
  sources: ExternalSource[];
}

/**
 * Compact, monochrome Sources bar rendered at the top of AI Tutor responses —
 * directly above the generated answer. Lists the real retrieved sources from the
 * Knowledge Engine as clickable chips that open the original source URL.
 */
export function SourceBar({ sources }: SourceBarProps) {
  if (!sources?.length) return null;

  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5 animate-fade-in" aria-label="Sources used for this response">
      <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#8E8E9E]" aria-hidden="true" />
      <span className="text-[11px] font-semibold text-[#D4D4D8]">Sources</span>
      {sources.map((source) => (
        <a
          key={source.id}
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          title={source.title}
          aria-label={`Open source: ${source.title}`}
          className="group inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-white/[0.10] bg-white/[0.03] py-1 pl-1.5 pr-2.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:border-white/20 hover:bg-white/[0.06]"
        >
          {source.favicon ? (
            <img
              src={source.favicon}
              alt=""
              aria-hidden="true"
              className="h-[14px] w-[14px] shrink-0 rounded-full border border-white/[0.08] bg-[#262629] object-contain p-[1px]"
              onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
            />
          ) : (
            <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#8E8E9E]" aria-hidden="true" />
          )}
          <span className="max-w-[180px] truncate">{source.domain}</span>
          <ExternalLink className="h-3 w-3 shrink-0 text-[#6B7280] group-hover:text-[#8FC0FF]" aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}
