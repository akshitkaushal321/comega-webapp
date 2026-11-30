"use client";

import { useEffect, useState } from "react";
import { animate, useReducedMotion } from "framer-motion";
import { EASE } from "@/lib/motion";

/** Counts from 0 to target once `start` becomes true and returns a formatted string. */
export function useCountUp(
  target: number,
  start: boolean,
  format: (value: number) => string,
  duration = 1.4
) {
  const [value, setValue] = useState(0);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!start) return;
    if (reduced) {
      setValue(target);
      return;
    }
    const controls = animate(0, target, {
      duration,
      ease: EASE,
      onUpdate: (v) => setValue(v),
    });
    return () => controls.stop();
  }, [start, target, duration, reduced]);

  return format(value);
}
