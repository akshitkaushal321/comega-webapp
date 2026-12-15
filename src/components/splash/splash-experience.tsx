"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Tune the splash handoff timing here (mirrors desktop/electron/splash.html). */
const MIN_DISPLAY_MS = 3200;
const MAX_WAIT_MS = 8000;
const EXIT_FADE_MS = 700;
const REDUCED_EXIT_FADE_MS = 600;

function resolveNextTarget(): string {
  if (typeof window === "undefined") return "/tutor";
  const raw = new URLSearchParams(window.location.search).get("next");
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/tutor";
  if (raw.startsWith("/splash")) return "/tutor";
  return raw;
}

export function SplashExperience() {
  const router = useRouter();
  const stageRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const next = resolveNextTarget();
    router.prefetch(next);

    const stage = stageRef.current;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = Date.now();
    let exited = false;
    let navigated = false;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;
    let navTimer: ReturnType<typeof setTimeout> | undefined;

    const navigate = () => {
      if (navigated) return;
      navigated = true;
      router.replace(next);
    };

    const exit = () => {
      if (exited) return;
      exited = true;
      stage?.classList.add("out");
      navTimer = setTimeout(navigate, reduceMotion ? REDUCED_EXIT_FADE_MS : EXIT_FADE_MS);
    };

    const finish = () => {
      if (exited) return;
      const wait = Math.max(0, MIN_DISPLAY_MS - (Date.now() - start));
      exitTimer = setTimeout(exit, wait);
    };

    // The splash document is already the app entry on the web, so report ready
    // immediately and let MIN_DISPLAY_MS hold the animation.
    finish();

    // Hard timeout: continue anyway if anything stalls.
    const hardTimeout = setTimeout(navigate, MAX_WAIT_MS);

    return () => {
      clearTimeout(exitTimer);
      clearTimeout(navTimer);
      clearTimeout(hardTimeout);
    };
  }, [router]);

  return (
    <div className="cm-splash" role="presentation" aria-hidden="true">
      <main className="cm-splash-stage" ref={stageRef}>
        <div className="cm-splash-bloom" />
        <svg className="cm-splash-ring" viewBox="0 0 132 132" aria-hidden="true">
          <defs>
            <linearGradient id="cm-splash-ring-gradient" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#e83d91" stopOpacity="0" />
              <stop offset=".6" stopColor="#e83d91" />
              <stop offset="1" stopColor="#fff" />
            </linearGradient>
          </defs>
          <circle className="cm-splash-ring-track" cx="66" cy="66" r="62" />
          <circle className="cm-splash-ring-arc" cx="66" cy="66" r="62" />
        </svg>
        <div className="cm-splash-logo">
          <img src="/brand/comega-splash-icon.svg" alt="" draggable={false} />
        </div>
      </main>
    </div>
  );
}
