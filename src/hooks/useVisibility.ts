"use client";

import { useEffect, useRef, useState } from "react";

/** Tracks whether an element is currently on screen (unlike useInView, it toggles back). */
export function useVisibility<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: "80px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, visible };
}
