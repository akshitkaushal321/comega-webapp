"use client";

import { motion, useReducedMotion } from "framer-motion";
import { SectionHead } from "@/components/marketing/primitives";
import { useInView } from "@/hooks/useInView";
import { DUR, EASE } from "@/lib/motion";

const STEPS = [
  { title: "Bring your subjects together", text: "Create a subject space and add the materials that already help you learn." },
  { title: "Learn through conversation", text: "Ask your tutor, explore your notes, and make sense of ideas in context." },
  { title: "Practice with purpose", text: "Check your understanding and see which ideas are ready for another look." },
  { title: "Find your next step", text: "Bring activity and progress together, then keep the learning loop moving." },
];

export function HowItWorks() {
  const { ref, inView } = useInView<HTMLDivElement>();
  const reduced = useReducedMotion();

  return (
    <section id="how" className="ck-section">
      <div className="ck-wrap">
        <SectionHead
          eyebrow="A learning loop that learns with you"
          title="Start with what you’re learning."
          muted="Build from there."
          description="Comega connects the everyday parts of studying into a rhythm you can return to."
        />
        <div className="ck-steps" ref={ref}>
          <motion.div
            className="ck-step-line"
            aria-hidden="true"
            initial={reduced ? false : { scaleX: 0 }}
            animate={inView ? { scaleX: 1 } : undefined}
            transition={{ duration: 1.2, ease: EASE }}
          />
          <motion.div
            className="ck-step-line-v"
            aria-hidden="true"
            initial={reduced ? false : { scaleY: 0 }}
            animate={inView ? { scaleY: 1 } : undefined}
            transition={{ duration: 1.2, ease: EASE }}
          />
          {STEPS.map((step, i) => {
            const delay = 0.25 + i * 0.28;
            return (
              <div className="ck-step" key={step.title}>
                <motion.span
                  className="ck-dot"
                  aria-hidden="true"
                  initial={reduced ? false : { scale: 0 }}
                  animate={inView ? {
                    scale: 1,
                    boxShadow: [
                      "0 0 0 0 rgba(255,255,255,0)",
                      "0 0 0 7px rgba(255,255,255,0.10)",
                      "0 0 0 0 rgba(255,255,255,0)",
                    ],
                  } : undefined}
                  transition={{
                    scale: { duration: DUR.micro, ease: EASE, delay },
                    boxShadow: { duration: 1.1, ease: "easeOut", delay },
                  }}
                />
                <motion.div
                  initial={reduced ? false : { opacity: 0, y: 12 }}
                  animate={inView ? { opacity: 1, y: 0 } : undefined}
                  transition={{ duration: DUR.standard, ease: EASE, delay: delay + 0.12 }}
                >
                  <h3 className="ck-h3">{step.title}</h3>
                  <p>{step.text}</p>
                </motion.div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
