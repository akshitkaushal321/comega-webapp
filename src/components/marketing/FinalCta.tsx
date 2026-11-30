"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import IntroAnimation from "@/components/IntroAnimation";
import { AnimatedWords, Reveal } from "@/components/marketing/primitives";
import { useVisibility } from "@/hooks/useVisibility";

export function FinalCta() {
  const { ref, visible } = useVisibility<HTMLDivElement>();
  const router = useRouter();
  const tryButtonRef = useRef<HTMLAnchorElement>(null);
  return (
    <section id="cta" className="ck-section ck-cta-section">
      <div className="ck-wrap">
        <div className={`ck-final${visible ? "" : " ck-paused"}`} ref={ref}>
          <div className="ck-rings" aria-hidden="true">
            <span className="ck-ring" />
            <span className="ck-ring" />
            <span className="ck-ring" />
          </div>
          <AnimatedWords
            as="h2"
            className="ck-h2"
            text="Bring your learning into focus."
            mutedFrom={3}
          />
          <Reveal delay={0.15}>
            <p>One connected space for the subjects, questions, and progress that make learning yours.</p>
          </Reveal>
          <Reveal delay={0.25}>
            <Link ref={tryButtonRef} href="/tutor" className="ck-btn primary">Try Comega</Link>
          </Reveal>
          <IntroAnimation originRef={tryButtonRef} onFinish={() => router.push("/tutor")} />
        </div>
      </div>
    </section>
  );
}
