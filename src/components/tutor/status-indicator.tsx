"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ComegaIcon } from "@/components/ui/comega-icons";

/** Editable default rotation phrases shown while Comega is retrieving/researching. */
export const DEFAULT_STATUS_PHRASES: readonly string[] = [
  "Retrieving information",
  "Searching sources",
  "Reading results",
  "Cross-checking facts",
  "Putting it together",
];

const ROTATE_INTERVAL_MS = 2200;
const EXIT_DURATION_MS = 350;

export interface StatusIndicatorProps {
  /** Optional custom phrase list for different tools (e.g. web search, memory lookup). */
  phrases?: readonly string[];
}

/**
 * Animated status indicator shown while the AI is retrieving/researching
 * and fading out once the first response token arrives.
 */
export function StatusIndicator({ phrases = DEFAULT_STATUS_PHRASES }: StatusIndicatorProps) {
  const activePhrases = phrases.length > 0 ? phrases : DEFAULT_STATUS_PHRASES;
  const [index, setIndex] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [exitingPhrase, setExitingPhrase] = useState<string | null>(null);
  const [textWidth, setTextWidth] = useState<number | undefined>(undefined);
  const measureRef = useRef<HTMLSpanElement | null>(null);

  const currentPhrase = activePhrases[index % activePhrases.length] ?? DEFAULT_STATUS_PHRASES[0];

  // Show how long this response has been processing, starting from zero.
  useEffect(() => {
    const timer = window.setInterval(() => setElapsedSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Rotate phrases every ~2.2s with an overlap window for the exit slide.
  useEffect(() => {
    if (activePhrases.length <= 1) return;
    let exitTimer: number | undefined;
    const interval = window.setInterval(() => {
      setIndex((prev) => {
        const leaving = activePhrases[prev % activePhrases.length] ?? "";
        setExitingPhrase(leaving);
        exitTimer = window.setTimeout(() => setExitingPhrase(null), EXIT_DURATION_MS);
        return (prev + 1) % activePhrases.length;
      });
    }, ROTATE_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
      if (exitTimer !== undefined) window.clearTimeout(exitTimer);
    };
  }, [activePhrases]);

  // Measure the active phrase width so the wrapper animates smoothly without dot jitter.
  useLayoutEffect(() => {
    if (!measureRef.current) return;
    setTextWidth(Math.ceil(measureRef.current.getBoundingClientRect().width));
  }, [currentPhrase]);

  return (
    <div className="cm-status-root flex items-center gap-2.5 py-1.5" role="status">
      {/* Existing Comega logo with soft glow ring + gentle breathing scale */}
      <span className="relative grid h-5 w-5 shrink-0 place-items-center" aria-hidden="true">
        <span className="cm-status-glow absolute inset-[-7px] rounded-full" />
        <ComegaIcon className="cm-status-logo h-5 w-5" />
      </span>

      <div className="flex items-center text-[13px] font-medium tracking-[0.01em]">
        {/* Hidden sizer for exact smooth width transitions */}
        <span
          ref={measureRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute whitespace-nowrap text-[13px] font-medium tracking-[0.01em]"
        >
          {currentPhrase}
        </span>

        {/* Clipped fixed-height phrase viewport */}
        <span
          aria-live="polite"
          className="cm-status-viewport relative inline-block h-[22px] overflow-hidden align-middle leading-[22px]"
          style={textWidth !== undefined ? { width: `${textWidth}px` } : undefined}
        >
          {exitingPhrase && (
            <span
              key={`exit-${exitingPhrase}-${index}`}
              aria-hidden="true"
              className="cm-status-phrase cm-status-phrase-exit cm-status-shimmer absolute left-0 top-0 whitespace-nowrap"
            >
              {exitingPhrase}
            </span>
          )}
          <span
            key={`enter-${currentPhrase}-${index}`}
            className="cm-status-phrase cm-status-phrase-enter cm-status-shimmer inline-block whitespace-nowrap"
          >
            {currentPhrase}
          </span>
        </span>

        <span className="ml-1.5 whitespace-nowrap text-[11px] font-normal tabular-nums text-white/60">
          {elapsedSeconds}s
        </span>

        {/* Three staggered bouncing purple dots */}
        <span className="ml-1 inline-flex items-center gap-[3px]" aria-hidden="true">
          <span className="cm-status-dot" />
          <span className="cm-status-dot" />
          <span className="cm-status-dot" />
        </span>
      </div>
    </div>
  );
}
