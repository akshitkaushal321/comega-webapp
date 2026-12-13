"use client";

import { ChevronDown } from "lucide-react";
import { RESEARCH_STAGE_LABELS } from "@/lib/sism/research-stages";
import type { SISMResearchStage } from "@/types/sism";

interface ThinkingIndicatorProps {
  /** Backend-sent pipeline stage (live phase only; rendered verbatim, never invented). */
  stage?: SISMResearchStage | null;
  /** "live" while waiting for the first token, "done" once the answer starts. */
  mode: "live" | "done";
  /** Real elapsed seconds until the first token (done phase). */
  thoughtSeconds?: number | null;
  /** Real number of retrieved sources (done phase). */
  sourceCount?: number;
  sourcesOpen?: boolean;
  onToggleSources?: () => void;
}

/**
 * Reference-style thinking status (comega-chat.html): a pulsing pink dot
 * with a shimmer label showing the backend's current stage while live,
 * then collapsing to "Thought for Xs · N sources" (real values only).
 * The sources part is omitted entirely when there are no sources.
 */
export function ThinkingIndicator({
  stage,
  mode,
  thoughtSeconds = null,
  sourceCount = 0,
  sourcesOpen = false,
  onToggleSources,
}: ThinkingIndicatorProps) {
  if (mode === "live") {
    return (
      <div className="flex min-h-[28px] items-center gap-2.5 text-[14px] text-[#98919c]" role="status">
        <span className="cm-think-dot live" aria-hidden="true" />
        <span aria-live="polite" className="cm-shimmer-label">
          {stage ? RESEARCH_STAGE_LABELS[stage] : "Thinking…"}
        </span>
      </div>
    );
  }

  const parts: string[] = [];
  if (thoughtSeconds !== null) parts.push(`Thought for ${thoughtSeconds}s`);
  if (sourceCount > 0) parts.push(sourceCount === 1 ? "1 source" : `${sourceCount} sources`);
  if (!parts.length) return null;

  const label = parts.join(" · ");
  const content = (
    <>
      <span className="cm-think-dot" aria-hidden="true" />
      <span>{label}</span>
      {sourceCount > 0 && (
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#98919c] transition-transform duration-300 ${
            sourcesOpen ? "rotate-180" : ""
          }`}
          strokeWidth={2}
          aria-hidden="true"
        />
      )}
    </>
  );

  if (sourceCount > 0 && onToggleSources) {
    return (
      <button
        type="button"
        onClick={onToggleSources}
        aria-expanded={sourcesOpen}
        aria-label={`${label}, ${sourcesOpen ? "hide" : "show"} sources`}
        className="flex min-h-[28px] items-center gap-2.5 rounded-md text-left text-[14px] text-[#98919c] transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-[#ff6fae] focus-visible:outline-offset-2"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="flex min-h-[28px] items-center gap-2.5 text-[14px] text-[#98919c]" role="status">
      {content}
    </div>
  );
}
