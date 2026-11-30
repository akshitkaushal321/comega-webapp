/**
 * Central motion configuration for the marketing site.
 * Change values here to tune every animation across the page.
 */
export const EASE: [number, number, number, number] = [0.2, 0.7, 0.2, 1];

export const DUR = {
  micro: 0.2,
  standard: 0.55,
  hero: 0.9,
  slow: 1.2,
} as const;

export const STAGGER = {
  word: 0.06,
  headingWord: 0.04,
  medium: 0.1,
  tile: 0.1,
  node: 0.15,
} as const;

export const VIEW_ONCE = { once: true, margin: "-80px" } as const;

export const rise = (distance = 24) => ({
  hidden: { opacity: 0, y: distance },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: DUR.standard, ease: EASE },
  },
});

export const fade = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: DUR.standard, ease: EASE } },
};

export const wordGroup = {
  hidden: {},
  show: { transition: { staggerChildren: STAGGER.word } },
};

export const wordItem = {
  hidden: { y: "110%" },
  show: {
    y: "0%",
    transition: { duration: DUR.hero, ease: EASE },
  },
};

export const headingGroup = {
  hidden: {},
  show: { transition: { staggerChildren: STAGGER.headingWord } },
};

export const headingWord = {
  hidden: { y: "110%" },
  show: {
    y: "0%",
    transition: { duration: DUR.standard, ease: EASE },
  },
};
