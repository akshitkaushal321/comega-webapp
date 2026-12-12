"use client";

import { motion } from "framer-motion";
import { ExternalLink, Globe2 } from "lucide-react";
import type { ExternalSource } from "@/types/research";

interface SourceBarProps {
  sources: ExternalSource[];
}

/**
 * Clean, compact Sources bar at the top of AI Tutor responses.
 * Shows source chips with favicon, domain, and clickable link.
 */
export function SourceBar({ sources }: SourceBarProps) {
  if (!sources?.length) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="mb-3"
      aria-label="Sources used for this response"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#8E8E9E]" aria-hidden="true" />
        <span className="text-[11px] font-semibold text-[#D4D4D8]">Sources</span>
        {sources.map((source, idx) => (
          <motion.a
            key={source.id}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            title={source.title}
            aria-label={`Open source: ${source.title}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
            className="group inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-white/[0.10] bg-white/[0.03] py-1 pl-1.5 pr-2.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:border-white/20 hover:bg-white/[0.06]"
            whileHover={{ scale: 1.02 }}
          >
            {source.favicon ? (
              <img
                src={source.favicon}
                alt=""
                aria-hidden="true"
                className="h-[14px] w-[14px] shrink-0 rounded-full border border-white/[0.08] bg-[var(--card-surface)] object-contain p-[1px]"
                onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
              />
            ) : (
              <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#8E8E9E]" aria-hidden="true" />
            )}
            <span className="max-w-[200px] truncate">{source.domain}</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-[#6B7280] group-hover:text-[#8FC0FF]" aria-hidden="true" />
          </motion.a>
        ))}
      </div>
    </motion.div>
  );
}
