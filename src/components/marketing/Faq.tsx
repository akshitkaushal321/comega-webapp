"use client";

import { useState } from "react";
import { AnimatedWords } from "@/components/marketing/primitives";

const QUESTIONS = [
  {
    question: "What is Comega?",
    answer: "Comega is a Personal Learning Intelligence System: an AI tutor, subject library, assessments, and progress view built to work together.",
  },
  {
    question: "How does the AI tutor know what I’m studying?",
    answer: "Your tutor works from the subjects and materials you add, so answers stay connected to your own notes.",
  },
  {
    question: "Can I use Comega for different subjects?",
    answer: "Yes. Each subject gets its own space, and your progress comes together in one dashboard.",
  },
  {
    question: "How much does Comega cost?",
    answer: "Plan and pricing details will be shared before access opens.",
  },
  {
    question: "Is the learning system available now?",
    answer: "Yes. You can sign in to the Comega web app from any Try Comega button on this page and use AI Tutor, your subject library, assessments, flashcards, and your progress dashboard.",
  },
];

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section className="ck-section">
      <div className="ck-wrap ck-faq">
        <AnimatedWords
          as="h2"
          className="ck-h2"
          text="A few things you might be wondering."
          mutedFrom={3}
        />
        <div>
          {QUESTIONS.map((item, i) => {
            const isOpen = open === i;
            return (
              <div className={`ck-faq-item${isOpen ? " open" : ""}`} key={item.question}>
                <button
                  type="button"
                  className="ck-faq-trigger"
                  aria-expanded={isOpen}
                  aria-controls={`ck-faq-panel-${i}`}
                  onClick={() => setOpen(isOpen ? null : i)}
                >
                  {item.question}
                  <span className="ck-faq-plus" aria-hidden="true">+</span>
                </button>
                <div className="ck-faq-panel" id={`ck-faq-panel-${i}`} role="region">
                  <div><p>{item.answer}</p></div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
