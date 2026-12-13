"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import type { ExternalSource } from "@/types/research";

interface SourceReferencesProps {
  sources: ExternalSource[];
}

/**
 * Compact "N sources" pill below the answer that expands into a neat
 * list/grid of source rows (favicon, title, domain, snippet).
 * Neutral existing tokens only: card surface, white borders, muted text.
 */
export function SourceReferences({ sources }: SourceReferencesProps) {
  const [open, setOpen] = useState(false);
  if (!sources?.length) return null;

  const visible = sources.slice(0, 4);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="mt-3"
      aria-label="Sources used for this response"
    >
      <motion.button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        whileTap={{ scale: 0.98 }}
        transition={{ type: "spring", stiffness: 400, damping: 30 }}
        className="group inline-flex min-h-[36px] items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] py-1.5 pl-2 pr-3 text-[12px] font-medium text-[#d4d4d8] transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-white/60 focus-visible:outline-offset-2"
      >
        <span className="flex -space-x-1.5">
          {visible.map((source) =>
            source.favicon ? (
              <img
                key={source.id}
                src={source.favicon}
                alt=""
                aria-hidden="true"
                className="h-[18px] w-[18px] rounded-full border border-[#171719] bg-[var(--card-surface)] object-contain p-[2px]"
                onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
              />
            ) : null
          )}
        </span>
        <span>{sources.length} source{sources.length === 1 ? "" : "s"}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-[#8e8e96] transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </motion.button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {sources.map((source, idx) => (
                <motion.a
                  key={source.id}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                  className="group flex min-w-0 items-start gap-2.5 rounded-[10px] border border-white/[0.08] bg-white/[0.02] p-3 transition-colors hover:border-white/[0.16] hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-white/60 focus-visible:outline-offset-2"
                >
                  {source.favicon ? (
                    <img
                      src={source.favicon}
                      alt=""
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 rounded-[4px]"
                      onError={(event) => { event.currentTarget.style.display = "none"; }}
                    />
                  ) : (
                    <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-[4px] bg-white/[0.08] text-[9px] font-semibold text-[#d4d4d8]">
                      {source.id}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium leading-snug text-[#E5E7EB] group-hover:text-white">
                        {source.title}
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-[#6B7280] transition-colors group-hover:text-white" aria-hidden="true" />
                    </span>
                    {source.snippet && (
                      <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-relaxed text-[#9CA3AF]">
                        {source.snippet}
                      </span>
                    )}
                    <span className="mt-1 block truncate text-[11px] text-[#71717A]">
                      {source.domain}
                      {source.publishedDate ? ` · ${source.publishedDate}` : ""}
                    </span>
                  </span>
                </motion.a>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
