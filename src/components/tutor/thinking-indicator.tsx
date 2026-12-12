"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { RESEARCH_STAGE_LABELS } from "@/lib/sism/research-stages";
import type { SISMResearchStage } from "@/types/sism";

interface ThinkingIndicatorProps {
  /** Current pipeline stage while waiting for the first token. */
  stage?: SISMResearchStage | null;
  /** Retained for caller compatibility; the header now reads "Thinking". */
  phrases?: readonly string[];
}

/**
 * ChatGPT-style thinking indicator: a slowly rotating intelligence mark,
 * a live "Thinking · Ns" counter, and a chevron that expands the current
 * pipeline stage. Solid white type, no glow/shimmer. Replaces the old
 * rotating-phrase StatusIndicator on the tutor stream.
 */
export function ThinkingIndicator({ stage }: ThinkingIndicatorProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  const stageLabel = stage ? RESEARCH_STAGE_LABELS[stage] : null;

  return (
    <div className="py-1" role="status">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="group inline-flex items-center gap-2 rounded-full py-1 pr-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25"
      >
        {/* Rotating intelligence mark */}
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4 shrink-0 text-white motion-safe:animate-[spin_3s_linear_infinite]"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M12 2c.6 5.9 2.1 8.9 5.4 10.6-3.3 1.7-4.8 4.7-5.4 9.4-.6-4.7-2.1-7.7-5.4-9.4C9.9 10.9 11.4 7.9 12 2Z" />
        </svg>
        <span aria-live="polite" className="text-[13px] font-medium leading-none text-white">
          Thinking · {elapsedSeconds}s
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-white/60 transition-transform duration-300 group-hover:text-white ${expanded ? "rotate-180" : ""}`}
          strokeWidth={2}
          aria-hidden="true"
        />
      </button>

      <div
        className={`grid transition-all duration-300 ease-out ${expanded && stageLabel ? "mt-1 opacity-100 [grid-template-rows:1fr]" : "opacity-0 [grid-template-rows:0fr]"}`}
        aria-hidden={!expanded}
      >
        <div className="overflow-hidden">
          <p className="pl-6 text-[12px] leading-snug text-white/50">
            {stageLabel ?? "Working on your answer…"}
          </p>
        </div>
      </div>
    </div>
  );
}
