"use client";

import { useRef } from "react";
import { useInView as useMotionInView } from "framer-motion";
import { VIEW_ONCE } from "@/lib/motion";

/** Shared scroll-reveal hook. Fires once, 80px before the element enters view. */
type Margin = "-80px" | "-60px" | "0px";

export function useInView<T extends HTMLElement = HTMLDivElement>(margin: Margin = "-80px") {
  const ref = useRef<T>(null);
  const inView = useMotionInView(ref, { ...VIEW_ONCE, margin });
  return { ref, inView };
}
