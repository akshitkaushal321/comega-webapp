"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import IntroAnimation from "@/components/IntroAnimation";
import { AnimatedWords, Reveal } from "@/components/marketing/primitives";
import { useInView } from "@/hooks/useInView";
import { DUR, EASE } from "@/lib/motion";

const INCLUDES = [
  "AI tutor connected to your learning",
  "Subject spaces with study materials together",
  "Practice and progress in one view",
];

export function Pricing() {
  const { ref, inView } = useInView<HTMLDivElement>();
  const reduced = useReducedMotion();
  const router = useRouter();
  const tryButtonRef = useRef<HTMLAnchorElement>(null);

  return (
    <section id="pricing" className="ck-section">
      <div className="ck-wrap ck-pricing">
        <div>
          <Reveal><span className="ck-eyebrow">Pricing</span></Reveal>
          <AnimatedWords
            as="h2"
            className="ck-h2"
            text="A clearer picture of the product. Pricing, soon."
            mutedFrom={7}
          />
        </div>

        <div className="ck-price-card" ref={ref}>
          <motion.div
            className="ck-price-top-line"
            aria-hidden="true"
            initial={reduced ? false : { scaleX: 0 }}
            animate={inView ? { scaleX: 1 } : undefined}
            transition={{ duration: 0.9, ease: EASE, delay: 0.15 }}
          />
          <h3 className="ck-h3">Coming soon</h3>
          <p>Plan and pricing details will be shared before access opens.</p>
          <ul className="ck-price-list">
            {INCLUDES.map((item, i) => (
              <motion.li
                key={item}
                initial={reduced ? false : { opacity: 0, x: -8 }}
                animate={inView ? { opacity: 1, x: 0 } : undefined}
                transition={{ duration: DUR.micro, ease: EASE, delay: 0.3 + i * 0.1 }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <motion.path
                    d="M3 8.5L6.5 12L13 4.5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={reduced ? false : { pathLength: 0 }}
                    animate={inView ? { pathLength: 1 } : undefined}
                    transition={{ duration: 0.5, ease: EASE, delay: 0.4 + i * 0.1 }}
                  />
                </svg>
                {item}
              </motion.li>
            ))}
          </ul>
          <Link ref={tryButtonRef} href="/tutor" className="ck-btn primary">Try Comega</Link>
          <IntroAnimation originRef={tryButtonRef} onFinish={() => router.push("/tutor")} />
        </div>
      </div>
    </section>
  );
}
