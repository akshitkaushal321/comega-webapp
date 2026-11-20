"use client";

/**
 * PageTransition
 *
 * Wraps page content in a React <ViewTransition> so that directional
 * horizontal slides play when the top-nav Links fire transitionTypes:
 *   - 'nav-forward' → old page exits left, new page enters from right
 *   - 'nav-back'    → old page exits right, new page enters from left
 *
 * The CSS animations are defined in globals.css under
 * "Page Slide Transitions (ViewTransition API)".
 *
 * Usage: wrap the outermost JSX returned by each page.tsx in this component.
 */

import { ViewTransition } from "react";
import type { ReactNode } from "react";

export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        default: "none",
      }}
      exit={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        default: "none",
      }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
