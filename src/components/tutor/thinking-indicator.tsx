"use client";

import { ComegaIcon } from "@/components/ui/comega-icons";
import { RESEARCH_STAGE_LABELS, isResearchStage } from "@/lib/sism/research-stages";
import type { SISMResearchStage } from "@/types/sism";

interface ThinkingIndicatorProps {
  /** Current backend-driven research stage; renders the matching activity label. */
  stage?: SISMResearchStage | null;
}

/** Animated Comega brand mark shown before the first streamed token. */
export function ThinkingIndicator({ stage }: ThinkingIndicatorProps) {
  const activeStage = stage && isResearchStage(stage) ? stage : null;
  const label = activeStage ? RESEARCH_STAGE_LABELS[activeStage] : "Researching";

  return (
    <div className="flex items-center gap-2.5 py-1.5" role="status" aria-live="polite">
      <span className="relative grid h-5 w-5 place-items-center" aria-hidden="true">
        <span className="cm-thinking-glow absolute inset-[-7px] rounded-full" />
        <ComegaIcon className="cm-thinking-icon h-5 w-5" />
      </span>
      <span className="flex items-center gap-1.5 text-[13px] font-medium tracking-[0.01em]">
        <span key={activeStage ?? "default"} className="research-stage-label">
          {label}
        </span>
        <span className="cm-thinking-dot">.</span>
        <span className="cm-thinking-dot">.</span>
        <span className="cm-thinking-dot">.</span>
      </span>
    </div>
  );
}
