"use client";

import dynamic from "next/dynamic";
import { ComegaLogo } from "@/components/ui/comega-icons";
import { LoginCard, type LoginCardProps } from "./login-card";

// WebGL scene: client-only (no SSR) and self-gated to >=1024px viewports.
const PlanetScene = dynamic(
  () => import("./planet-scene").then((m) => m.PlanetScene),
  { ssr: false }
);

export interface DesktopLoginProps extends LoginCardProps {
  /** Increments on each email keystroke; speeds the planet up (reference behaviour). */
  boostSignal: number;
}

/**
 * Desktop (>=1024px) login layout from reference/comega-login-new.html:
 * full-height 3D planet scene on the left, glass login card on the right.
 * Fluid at any desktop size (no fixed 1440x900 stage scaling).
 */
export function DesktopLogin({ boostSignal, ...cardProps }: DesktopLoginProps) {
  return (
    <div
      className="relative hidden h-screen overflow-hidden lg:block"
      style={{
        background: "radial-gradient(circle at 33% 46%, #350d26 0, #09070c 52%)",
      }}
    >
      <PlanetScene boostSignal={boostSignal} />

      <div className="absolute left-16 top-11 z-10">
        <ComegaLogo height={26} />
      </div>

      <h1 className="pointer-events-none absolute bottom-[72px] left-16 z-10 text-[clamp(40px,3.8vw,54px)] font-bold leading-[1.08] tracking-[-0.025em] text-[#f2eff3]">
        Learn smarter,
        <em className="block text-[#ff6fae]">not harder.</em>
      </h1>

      <div className="absolute right-16 top-1/2 z-20 w-[440px] -translate-y-1/2">
        <LoginCard {...cardProps} />
      </div>
    </div>
  );
}
