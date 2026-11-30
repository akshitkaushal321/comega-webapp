"use client";

import { useEffect } from "react";

/**
 * Reference 3D depth layer, adapted to the existing React/Framer animations.
 * Adds scroll reveals, subtle pointer tilt/glare and the pointer-following
 * violet wash. It never touches Framer's inline transforms — it uses the
 * independent CSS `rotate` / `scale` properties so both systems coexist.
 */
export function MarketingEffects() {
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (query.matches) return;

    const revealSelectors = [
      ".ck-sec-head", ".ck-tile", ".ck-step", ".sx-p", ".sx-board",
      ".sx-panel", ".sx-card", ".ck-price-card", ".ck-cpie",
      ".ck-banner", ".ck-about h2", ".ck-about p", ".ck-faq h2", ".ck-final",
    ];
    const tiltSelectors = [
      ".ck-tile", ".sx-p", ".sx-card", ".ck-price-card", ".ck-cpie",
    ];

    const revealItems = revealSelectors.flatMap((selector) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector))
    );
    const tiltItems = tiltSelectors.flatMap((selector) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector))
    );

    revealItems.forEach((element) => element.classList.add("r3"));

    let observer: IntersectionObserver | null = null;
    if ("IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add("in");
              observer?.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }
      );
      revealItems.forEach((element) => observer?.observe(element));
    } else {
      revealItems.forEach((element) => element.classList.add("in"));
    }

    const cleanups: Array<() => void> = [];
    tiltItems.forEach((element) => {
      element.classList.add("t3");
      const onMove = (event: PointerEvent) => {
        const rect = element.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        element.style.setProperty("--rx", `${((0.5 - y) * 7).toFixed(2)}deg`);
        element.style.setProperty("--ry", `${((x - 0.5) * 7).toFixed(2)}deg`);
        element.style.setProperty("--gx", `${(x * 100).toFixed(0)}%`);
        element.style.setProperty("--gy", `${(y * 100).toFixed(0)}%`);
      };
      const onLeave = () => {
        element.style.setProperty("--rx", "0deg");
        element.style.setProperty("--ry", "0deg");
      };
      element.addEventListener("pointermove", onMove);
      element.addEventListener("pointerleave", onLeave);
      cleanups.push(() => {
        element.removeEventListener("pointermove", onMove);
        element.removeEventListener("pointerleave", onLeave);
      });
    });

    const onPointerMove = (event: PointerEvent) => {
      document.documentElement.style.setProperty("--cx", `${event.clientX}px`);
      document.documentElement.style.setProperty("--cy", `${event.clientY}px`);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    return () => {
      observer?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      cleanups.forEach((cleanup) => cleanup());
      revealItems.forEach((element) => element.classList.remove("r3", "in"));
      tiltItems.forEach((element) => element.classList.remove("t3"));
    };
  }, []);

  return null;
}
