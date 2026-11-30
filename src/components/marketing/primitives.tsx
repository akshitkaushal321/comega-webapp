"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import {
  DUR,
  EASE,
  VIEW_ONCE,
  STAGGER,
  headingGroup,
  headingWord,
  wordGroup,
  wordItem,
} from "@/lib/motion";

type Trigger = "mount" | "view";

/** Splits text into words revealed from inside an overflow-hidden mask. */
export function AnimatedWords({
  text,
  mutedFrom = Infinity,
  gradientFrom = Infinity,
  className = "",
  group = "heading",
  trigger = "view",
  as: Tag = "span",
  delay = 0,
}: {
  text: string;
  mutedFrom?: number;
  gradientFrom?: number;
  className?: string;
  group?: "heading" | "hero";
  trigger?: Trigger;
  as?: "span" | "h1" | "h2" | "h3";
  delay?: number;
}) {
  const reduced = useReducedMotion();
  const words = text.split(" ");
  const groupVariants = group === "hero" ? wordGroup : headingGroup;
  const itemVariants = group === "hero" ? wordItem : headingWord;
  const stagger = group === "hero" ? STAGGER.word : STAGGER.headingWord;

  const props = trigger === "view"
    ? { initial: "hidden" as const, whileInView: "show" as const, viewport: VIEW_ONCE }
    : { initial: "hidden" as const, animate: "show" as const };

  if (reduced) {
    return (
      <Tag className={className}>
        {words.map((word, i) => (
          <span key={i} className={i >= gradientFrom ? "gradient" : i >= mutedFrom ? "muted" : undefined}>
            {word}{i < words.length - 1 ? " " : ""}
          </span>
        ))}
      </Tag>
    );
  }

  return (
    <Tag className={className}>
      <motion.span
        variants={{ ...groupVariants, show: { transition: { staggerChildren: stagger, delayChildren: delay } } }}
        {...props}
        style={{ display: "inline" }}
      >
        {words.map((word, i) => (
          <span className="ck-word-mask" key={i}>
            <motion.span
              className={`ck-word${i >= gradientFrom ? " gradient" : i >= mutedFrom ? " muted" : ""}`}
              variants={itemVariants}
            >
              {word}
            </motion.span>
          </span>
        )).reduce<ReactNode[]>((acc, node, i) => {
          acc.push(node);
          if (i < words.length - 1) acc.push(" ");
          return acc;
        }, [])}
      </motion.span>
    </Tag>
  );
}

/** Generic fade + rise reveal, fired once when scrolled into view. */
export function Reveal({
  children,
  delay = 0,
  y = 24,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  if (reduced) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={VIEW_ONCE}
      transition={{ duration: DUR.standard, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Eyebrow + two-tone heading + paragraph, grouped into one reveal moment. */
export function SectionHead({
  eyebrow,
  title,
  muted,
  description,
}: {
  eyebrow: string;
  title: string;
  muted?: string;
  description?: string;
}) {
  const reduced = useReducedMotion();
  const fadeIn = reduced
    ? {}
    : {
        initial: { opacity: 0 },
        whileInView: { opacity: 1 },
        viewport: VIEW_ONCE,
        transition: { duration: DUR.standard, ease: EASE },
      };

  return (
    <div className="ck-sec-head">
      <motion.span className="ck-eyebrow" {...fadeIn}>{eyebrow}</motion.span>
      <AnimatedWords
        as="h2"
        className="ck-h2"
        text={muted ? `${title} ${muted}` : title}
        mutedFrom={muted ? title.split(" ").length : Infinity}
      />
      {description && (
        <motion.p {...fadeIn} transition={{ duration: DUR.standard, ease: EASE, delay: 0.15 }}>
          {description}
        </motion.p>
      )}
    </div>
  );
}
