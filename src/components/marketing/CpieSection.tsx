"use client";

import { useState } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
} from "framer-motion";
import { AnimatedWords, Reveal } from "@/components/marketing/primitives";
import { useInView } from "@/hooks/useInView";
import { useVisibility } from "@/hooks/useVisibility";
import { DUR, EASE, STAGGER } from "@/lib/motion";

const NODES = [
  { label: "Subjects", hint: "Your materials", className: "n1", path: "M22 20 L50 43" },
  { label: "Tutor", hint: "Grounded answers", className: "n2", path: "M78 20 L50 43" },
  { label: "Practice", hint: "Find the gaps", className: "n3", path: "M22 67 L50 43" },
  { label: "Progress", hint: "Your next step", className: "n4", path: "M78 67 L50 43" },
];

export function CpieSection() {
  const { ref: hubRef, inView } = useInView<HTMLDivElement>();
  const { ref: bannerRef } = useInView<HTMLDivElement>();
  const { ref: hubVisibilityRef, visible: hubVisible } = useVisibility<HTMLDivElement>();
  const { ref: bannerVisibilityRef, visible: bannerVisible } = useVisibility<HTMLDivElement>();
  const [hovered, setHovered] = useState<number | null>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: bannerRef,
    offset: ["start end", "end start"],
  });
  const parallax = useTransform(scrollYProgress, [0, 1], [20, -20]);

  return (
    <section className="ck-section">
      <div className="ck-wrap">
        <div className="ck-cpie">
          <div>
            <Reveal><span className="ck-eyebrow">Connected by design</span></Reveal>
            <AnimatedWords
              as="h2"
              className="ck-h2"
              text="Core Precised Intelligence Engine"
              mutedFrom={3}
            />
            <Reveal delay={0.15}>
              <p>
                Core Precised Intelligence Engine (CPIE) connects your subjects, tutor, practice, and progress, so every answer stays grounded in what you’re studying.
              </p>
            </Reveal>
            <Reveal delay={0.25}>
              <a href="#about" className="ck-btn">The Comega vision <span aria-hidden="true">→</span></a>
            </Reveal>
          </div>

          <div
            className={`ck-hub${hubVisible ? "" : " ck-paused"}`}
            ref={(node) => { hubRef.current = node; hubVisibilityRef.current = node; }}
            role="img"
            aria-label="CPIE connects Subjects, Tutor, Practice and Progress"
          >
            <svg viewBox="0 0 100 87" preserveAspectRatio="none" aria-hidden="true">
              {NODES.map((node, i) => (
                <path key={node.label} className={`ck-flow${hovered === i ? " bright" : ""}`} d={node.path} />
              ))}
              {!reduced && NODES.map((node) => (
                <circle key={`dot-${node.label}`} className="ck-travel" r="0.9">
                  <animateMotion dur="2.4s" repeatCount="indefinite" path={node.path} />
                </circle>
              ))}
            </svg>

            {NODES.map((node, i) => (
              <motion.div
                key={node.label}
                className={`ck-node ${node.className}`}
                initial={reduced ? false : { opacity: 0, scale: 0.9 }}
                animate={inView ? { opacity: 1, scale: 1 } : undefined}
                transition={{ duration: DUR.standard, ease: EASE, delay: 0.2 + i * STAGGER.node }}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
              >
                <b>{node.label}</b>
                <small>{node.hint}</small>
              </motion.div>
            ))}

            <div className="ck-core"><div>CPIE<small>Engine</small></div></div>
          </div>
        </div>

        <div
          className={`ck-banner${bannerVisible ? "" : " ck-paused"}`}
          ref={(node) => { bannerRef.current = node; bannerVisibilityRef.current = node; }}
        >
          <motion.div className="ck-banner-parallax" style={reduced ? undefined : { y: parallax }} aria-hidden="true">
            <div className="ck-banner-glow" />
          </motion.div>
          <span className="ck-banner-badge">Introducing</span>
          <h3 className="ck-h3">
            <AnimatedWords text="Core Precised" />{" "}
            <span className="mute"><AnimatedWords text="Intelligence Engine" /></span>
          </h3>
        </div>
      </div>
    </section>
  );
}
