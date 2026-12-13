"use client";

import Image from "next/image";

interface ComegaIconProps {
  className?: string;
  glow?: boolean;
  gradient?: boolean;
  gapColor?: string;
}

/**
 * Comega Icon — Authentic purple brand icon with glow effect.
 */
export function ComegaIcon({
  className = "w-6 h-6",
  glow = false,
}: ComegaIconProps) {
  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 ${className} ${
        glow ? "drop-shadow-[0_0_10px_rgba(103,54,245,0.7)]" : ""
      }`}
    >
      <Image
        src="/brand/comega-new-icon.svg"
        alt="Comega Icon"
        width={42}
        height={39}
        className="w-full h-full object-contain"
        priority
      />
    </span>
  );
}

/**
 * Comega Full Logo — Icon + "Comega" wordmark.
 * Uses the authentic brand lockup image.
 */
export function ComegaLogo({
  className = "",
  glow = false,
  height = 28,
}: {
  className?: string;
  iconClassName?: string;
  textClassName?: string;
  glow?: boolean;
  height?: number;
}) {
  return (
    <div
      className={`inline-flex items-center ${
        glow ? "drop-shadow-[0_0_12px_rgba(103,54,245,0.5)]" : ""
      } ${className}`}
    >
      <Image
        src="/brand/comega-new-lockup.svg"
        alt="Comega"
        width={140}
        height={44}
        style={{ height: `${height}px`, width: "auto" }}
        className="object-contain"
        priority
      />
    </div>
  );
}

/**
 * BooksIcon — 3 tilted books for Study Library nav slot.
 */
export function BooksIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H9v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z" />
      <path d="M9 2h3.5A2.5 2.5 0 0 1 15 4.5V22H9V2Z" />
      <path d="M15 4.5a2.5 2.5 0 0 1 2.5-2.5H20v17.5a2.5 2.5 0 0 1-2.5 2.5H15V4.5Z" />
    </svg>
  );
}

/**
 * SidebarToggleIcon — minimal modern panel icon: thin rounded rectangle
 * with a left divider strip (same glyph as the reference sidebar toggle).
 */
export function SidebarToggleIcon({ className = "w-[18px] h-[18px]" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="4.5" width="18" height="15" rx="3.5" />
      <path d="M9.5 4.5v15" />
    </svg>
  );
}
