"use client";

import { useCallback } from "react";
import type { MouseEvent } from "react";

/** Updates --mx / --my CSS variables so a radial spotlight follows the cursor. */
export function useSpotlight<T extends HTMLElement = HTMLDivElement>() {
  return {
    onMouseMove: useCallback((event: MouseEvent<T>) => {
      const el = event.currentTarget;
      const rect = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      el.style.setProperty("--my", `${event.clientY - rect.top}px`);
    }, []),
  };
}
