"use client";

import { useEffect, useRef, useCallback } from "react";
import IntroAnimation from "@/components/IntroAnimation";

/**
 * DesktopDotsIntro — auto-starts the Comega signature animated dots entrance.
 * Reuses IntroAnimation exactly; triggers it programmatically on mount instead
 * of requiring a user click.
 */
export interface DesktopDotsIntroProps {
  /** Called when the dots animation finishes. Navigate to the next step here. */
  onFinish: () => void;
  /** Optional logo image URL. Falls back to "Comega" wordmark. */
  logoSrc?: string;
}

export default function DesktopDotsIntro({ onFinish, logoSrc }: DesktopDotsIntroProps) {
  const originRef = useRef<HTMLDivElement | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current || !originRef.current) return;
    startedRef.current = true;
    // Auto-trigger the click that starts IntroAnimation.
    originRef.current.click();
  }, []);

  const handleFinish = useCallback(() => {
    onFinish();
  }, [onFinish]);

  return (
    <>
      {/* Hidden origin element — IntroAnimation reads its rect for the burst center. */}
      <div ref={originRef} style={{ position: "fixed", top: 0, left: 0, width: 0, height: 0 }} />
      <IntroAnimation originRef={originRef} onFinish={handleFinish} logoSrc={logoSrc} logoText="Comega" />
    </>
  );
}
