"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { ChevronDown, ExternalLink, Globe2 } from "lucide-react";
import type { ExternalSource } from "@/types/research";

interface SourceReferencesProps {
  sources: ExternalSource[];
}

/**
 * Clean source cards displayed at the BOTTOM of the AI response.
 * Shows all sources with title, domain, snippet, and clickable link.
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
      className="mb-3"
      aria-label="Sources used for this response"
    >
      <motion.button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        transition={{ type: "spring", stiffness: 400, damping: 30 }}
        className="group inline-flex items-center gap-2 rounded-full border border-white/[0.10] bg-white/[0.03] py-1 pl-1.5 pr-2.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:border-white/20 hover:bg-white/[0.06]"
      >
        <span className="flex -space-x-1.5">
          {visible.map((source, idx) => (
            <motion.img
              key={source.id}
              src={source.favicon}
              alt=""
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.18, delay: idx * 0.04 }}
              className="h-[18px] w-[18px] rounded-full border border-[#171719] bg-[var(--card-surface)] object-contain p-[2px]"
              whileHover={{ scale: 1.12 }}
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
                  rel="noreferrer"
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{
                    duration: 0.2,
                    delay: idx * 0.045,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  whileHover={{ y: -2, scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  className="group flex min-w-0 flex-col gap-1.5 rounded-[10px] border border-white/[0.08] bg-white/[0.02] p-3 transition-colors hover:border-[#579BFF]/35 hover:bg-white/[0.05]"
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
                    <ExternalLink className="h-3 w-3 shrink-0 text-[#6B7280] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#8FC0FF]" aria-hidden="true" />
                  </div>
                  <p className="line-clamp-2 pl-[26px] text-[11px] leading-snug text-[#9CA3AF]">
                    {source.snippet}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pl-[26px] text-[10px] text-[#6B7280]">
                    <span className="truncate">{source.domain}</span>
                    {source.publishedDate && <span>` · ${source.publishedDate}`</span>}
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#8FC0FF] hover:text-[#A5C8FF] underline underline-offset-1"
                    >
                      Open source
                    </a>
                  </div>
                </motion.a>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
