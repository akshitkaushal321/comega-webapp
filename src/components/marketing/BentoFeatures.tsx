"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { SectionHead } from "@/components/marketing/primitives";
import { useInView } from "@/hooks/useInView";
import { useSpotlight } from "@/hooks/useSpotlight";
import { DUR, EASE, STAGGER, VIEW_ONCE } from "@/lib/motion";

const tileVariants = {
  hidden: { opacity: 0, y: 30, borderColor: "rgba(255,255,255,0.04)" },
  show: {
    opacity: 1,
    y: 0,
    borderColor: "rgba(255,255,255,0.08)",
    transition: { duration: DUR.standard, ease: EASE },
  },
};

const SPARK = [35, 55, 42, 70, 60, 88, 76, 100, 64, 82];
const FILES = [
  { title: "Cell structure", meta: "Lecture notes.pdf" },
  { title: "Biology", meta: "8 materials" },
];

function Tile({ className, children }: { className: string; children: ReactNode }) {
  const spotlight = useSpotlight<HTMLDivElement>();
  return (
    <motion.article className={`ck-tile ${className}`} variants={tileVariants} onMouseMove={spotlight.onMouseMove}>
      {children}
    </motion.article>
  );
}

function TypedText({ text, start }: { text: string; start: boolean }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!start) return;
    const id = window.setInterval(() => {
      setCount((n) => {
        if (n >= text.length) {
          window.clearInterval(id);
          return n;
        }
        return n + 1;
      });
    }, 24);
    return () => window.clearInterval(id);
  }, [start, text]);
  return (
    <>
      {text.slice(0, count)}
      {count < text.length && <span className="ck-caret" aria-hidden="true" />}
    </>
  );
}

function ChatPreview() {
  const { ref, inView } = useInView<HTMLDivElement>();
  const reduced = useReducedMotion();
  return (
    <div className="ck-chat" ref={ref}>
      <motion.div
        className="ck-bub u"
        initial={reduced ? false : { opacity: 0, scale: 0.9, y: 6 }}
        animate={inView ? { opacity: 1, scale: 1, y: 0 } : undefined}
        transition={{ duration: DUR.micro, ease: EASE, delay: 0.3 }}
      >
        How does natural selection work?
      </motion.div>
      <motion.div
        className="ck-bub t"
        initial={reduced ? false : { opacity: 0, y: 6 }}
        animate={inView ? { opacity: 1, y: 0 } : undefined}
        transition={{ duration: DUR.micro, ease: EASE, delay: 0.6 }}
      >
        {reduced || !inView
          ? "Let’s connect it to a familiar example from your Biology notes…"
          : <TypedText text="Let’s connect it to a familiar example from your Biology notes…" start={inView} />}
      </motion.div>
    </div>
  );
}

function FilesPreview() {
  const reduced = useReducedMotion();
  return (
    <div className="ck-files">
      {FILES.map((file, i) => (
        <motion.div
          key={file.title}
          initial={reduced ? false : { opacity: 0, x: -16 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={VIEW_ONCE}
          transition={{ duration: DUR.standard, ease: EASE, delay: 0.2 + i * 0.08 }}
        >
          <span>{file.title}</span><span>{file.meta}</span>
        </motion.div>
      ))}
    </div>
  );
}

function QuizPreview() {
  const { ref, inView } = useInView<HTMLDivElement>();
  const [revealed, setRevealed] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!inView) return;
    const id = window.setTimeout(() => setRevealed(true), reduced ? 0 : 1200);
    return () => window.clearTimeout(id);
  }, [inView, reduced]);

  return (
    <div className="ck-quiz" ref={ref}>
      <div>Prokaryote</div>
      <motion.div
        className={revealed ? "ok" : undefined}
        animate={revealed && !reduced ? { scale: [1, 1.03, 1] } : undefined}
        transition={{ duration: 0.4, ease: EASE }}
      >
        Eukaryote
      </motion.div>
      <div>Virus</div>
    </div>
  );
}

function SparkPreview() {
  const reduced = useReducedMotion();
  return (
    <div className="ck-spark" aria-hidden="true">
      {SPARK.map((height, i) => (
        <motion.i
          key={i}
          style={{ height: `${height}%` }}
          initial={reduced ? false : { scaleY: 0 }}
          whileInView={{ scaleY: 1 }}
          viewport={VIEW_ONCE}
          transition={{ duration: 0.7, ease: EASE, delay: 0.2 + i * 0.07 }}
        />
      ))}
    </div>
  );
}

export function BentoFeatures() {
  return (
    <section id="product" className="ck-section">
      <div className="ck-wrap">
        <SectionHead
          eyebrow="A connected learning space"
          title="Four parts."
          muted="One clearer way forward."
          description="Your tutor, materials, practice, and progress aren’t separate tools. They’re parts of the same picture."
        />
        <motion.div
          className="ck-bento"
          initial="hidden"
          whileInView="show"
          viewport={VIEW_ONCE}
          variants={{ hidden: {}, show: { transition: { staggerChildren: STAGGER.tile } } }}
        >
          <Tile className="a">
            <span className="ck-tag">AI tutor</span>
            <h3 className="ck-h3">Understand the why, not just the answer.</h3>
            <p>Ask a question, explore an idea, or work through a tricky step. Your tutor is grounded in what you’re studying.</p>
            <ChatPreview />
          </Tile>
          <Tile className="b">
            <span className="ck-tag">Subject library</span>
            <h3 className="ck-h3">Your materials, all in context.</h3>
            <p>Notes and study files live together by subject.</p>
            <FilesPreview />
          </Tile>
          <Tile className="c">
            <span className="ck-tag">Skill assessment</span>
            <h3 className="ck-h3">Practice that meets you where you are.</h3>
            <p>Reveal the gaps, then focus your next session.</p>
            <QuizPreview />
          </Tile>
          <Tile className="d">
            <span className="ck-tag">Learning dashboard</span>
            <h3 className="ck-h3">See a clearer picture of your progress.</h3>
            <p>Study time, assessment results, and subject progress come together in one calm, useful overview.</p>
            <SparkPreview />
          </Tile>
        </motion.div>
      </div>
    </section>
  );
}
