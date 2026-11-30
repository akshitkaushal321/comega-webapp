"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import IntroAnimation from "@/components/IntroAnimation";
import { AnimatedWords } from "@/components/marketing/primitives";
import { DashboardMockup } from "@/components/marketing/DashboardMockup";
import { useVisibility } from "@/hooks/useVisibility";
import { DUR, EASE } from "@/lib/motion";

export function Hero() {
  const reduced = useReducedMotion();
  const router = useRouter();
  const tryButtonRef = useRef<HTMLAnchorElement>(null);
  const { ref: heroRef, visible } = useVisibility<HTMLElement>();
  const step = (delay: number) => ({
    initial: reduced ? undefined : { opacity: 0, y: 24 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: DUR.standard, ease: EASE, delay },
  });

  return (
    <header className={`ck-hero${visible ? "" : " ck-paused"}`} id="top" ref={heroRef}>
      <motion.div
        className="ck-hero-grid"
        aria-hidden="true"
        initial={reduced ? undefined : { opacity: 0 }}
        animate={{ opacity: 0.7 }}
        transition={{ duration: 1.2, ease: EASE }}
      />
      <div className="ck-glow v" aria-hidden="true" />
      <div className="ck-glow o" aria-hidden="true" />

      <div className="ck-wrap">
        <motion.div {...step(0)}>
          <Link href="/download" className="ck-pill ck-pill-platform">
            <b>New</b>
            <span className="ck-pill-text">Subjects, tutor and progress in one place</span>
          </Link>
        </motion.div>

        <AnimatedWords
          as="h1"
          className="ck-h1 ck-hero-title"
          text="Learning makes more sense when it comes together."
          gradientFrom={4}
          group="hero"
          trigger="mount"
          delay={0.1}
        />

        <motion.p className="ck-hero-sub" {...step(0.2)}>
          Meet the intelligence system that brings your subjects, study materials, AI tutor, and progress into one learning space.
        </motion.p>

        <motion.div className="ck-cta-row" {...step(0.3)}>
          <Link ref={tryButtonRef} href="/tutor" className="ck-btn primary">
            Try Comega <ArrowUpRight aria-hidden="true" />
          </Link>
          <a href="#product" className="ck-btn">
            Explore Comega <ArrowDownRight aria-hidden="true" />
          </a>
        </motion.div>

        <IntroAnimation originRef={tryButtonRef} onFinish={() => router.push("/tutor")} />

        <DashboardMockup />
      </div>
    </header>
  );
}
