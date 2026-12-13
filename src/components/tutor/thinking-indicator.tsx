"use client";

import { RESEARCH_STAGE_LABELS } from "@/lib/sism/research-stages";
import type { SISMResearchStage } from "@/types/sism";

interface ThinkingIndicatorProps {
  /** Backend-sent pipeline stage (live phase only; rendered verbatim, never invented). */
  stage?: SISMResearchStage | null;
  /** "live" while waiting for the first token, "done" once the answer starts. */
  mode: "live" | "done";
  /** Real elapsed seconds until the first token (done phase). */
  thoughtSeconds?: number | null;
}

/**
 * Thinking status line: a pulsing dot with a shimmer label showing the
 * backend's current stage while live, then collapsing to the real
 * "Thought for Xs" once the answer starts.
 */
export function ThinkingIndicator({
  stage,
  mode,
  thoughtSeconds = null,
}: ThinkingIndicatorProps) {
  if (mode === "live") {
    return (
      <div className="flex min-h-[28px] items-center gap-2.5 text-[14px] text-[#98919c]" role="status">
        <span className="cm-think-dots live" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span aria-live="polite" className="cm-shimmer-label">
          {stage ? RESEARCH_STAGE_LABELS[stage] : "Thinking…"}
        </span>
      </div>
    );
  }

  if (thoughtSeconds === null) return null;

  return (
    <div className="flex min-h-[28px] items-center gap-2.5 text-[14px] text-[#98919c]" role="status">
      <span className="cm-think-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>Thought for {thoughtSeconds}s</span>
    </div>
  );
}
