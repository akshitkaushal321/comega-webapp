"use client";

import { motion, useReducedMotion } from "framer-motion";
import { AnimatedWords, Reveal } from "@/components/marketing/primitives";
import { useInView } from "@/hooks/useInView";
import { DUR, EASE } from "@/lib/motion";

const LINES = [
  "Comega is a Personal Learning Intelligence System built around a simple idea: students learn better when the places of their learning understand one another.",
  "Not more tabs. Not more noise.",
  "A clearer connection between what you’re learning and what comes next.",
];

export function About() {
  const { ref, inView } = useInView<HTMLParagraphElement>();
  const reduced = useReducedMotion();

  return (
    <section id="about" className="ck-section">
      <div className="ck-wrap ck-about">
        <Reveal><span className="ck-eyebrow">About Comega</span></Reveal>
        <AnimatedWords
          as="h2"
          className="ck-h2"
          text="We believe learning should feel like it belongs to you."
          mutedFrom={6}
        />
        <p ref={ref}>
          {LINES.map((line, i) => (
            <span className="ck-line-mask" key={i}>
              <motion.span
                style={{ display: "block" }}
                initial={reduced ? false : { y: "110%" }}
                animate={inView ? { y: "0%" } : undefined}
                transition={{ duration: DUR.standard, ease: EASE, delay: 0.1 + i * 0.12 }}
              >
                {line}
              </motion.span>
            </span>
          ))}
        </p>
      </div>
    </section>
  );
}
