"use client";

import { ComegaIcon } from "@/components/ui/comega-icons";

/** Animated Comega brand mark shown before the first streamed token. */
export function ThinkingIndicator() {
  return (
    <div className="flex items-center gap-2.5 py-1.5" role="status" aria-live="polite">
      <span className="relative grid h-5 w-5 place-items-center" aria-hidden="true">
        <span className="cm-thinking-glow absolute inset-[-7px] rounded-full" />
        <ComegaIcon className="cm-thinking-icon h-5 w-5" />
      </span>
      <span className="flex items-center gap-1 text-[13px] font-medium tracking-[0.01em]">
        <span className="cm-thinking-label">Synchronising</span>
        <span className="cm-thinking-dot">.</span>
        <span className="cm-thinking-dot">.</span>
        <span className="cm-thinking-dot">.</span>
      </span>
    </div>
  );
}
