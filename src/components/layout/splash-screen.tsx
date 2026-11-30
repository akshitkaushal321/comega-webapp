"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

export function SplashScreen() {
  const [phase, setPhase] = useState<"visible" | "fading" | "hidden">("visible");

  useEffect(() => {
    // Lock body scrolling while the launch screen is active
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // 1. Hold splash screen for ~1.0s
    const fadeTimer = setTimeout(() => {
      setPhase("fading");
    }, 1000);

    // 2. Allow 400ms for smooth fade transition before completely unmounting
    const removeTimer = setTimeout(() => {
      setPhase("hidden");
      document.body.style.overflow = originalOverflow || "";
    }, 1400);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(removeTimer);
      document.body.style.overflow = originalOverflow || "";
    };
  }, []);

  if (phase === "hidden") {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      onClick={() => setPhase("hidden")}
      className={`fixed inset-0 z-[9999] flex items-center justify-center bg-[#121212] select-none cursor-default ${
        phase === "fading"
          ? "opacity-0 pointer-events-none transition-opacity duration-400 ease-out"
          : "opacity-100"
      }`}
    >
      {/* Centered Brand Lockup — horizontal alignment of purple icon + Comega text */}
      <div className="flex items-center justify-center">
        <Image
          src="/brand/comega-new-lockup.svg"
          alt="Comega"
          width={180}
          height={56}
          priority
          className="w-40 sm:w-48 h-auto object-contain drop-shadow-[0_0_20px_rgba(103,54,245,0.35)]"
        />
      </div>
    </div>
  );
}
