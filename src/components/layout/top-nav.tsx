"use client";

import { memo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardCheck, LayoutDashboard, LibraryBig, PanelLeft } from "lucide-react";
import { ComegaIcon } from "@/components/ui/comega-icons";

interface TopNavProps {
  onToggleSidebar?: () => void;
  onOpenWelcomeModal?: () => void;
}

// Ordered left-to-right — used to compute nav direction for slide transitions.
// A nav item whose index is HIGHER than the current route is "forward" (slide right→left).
// A nav item whose index is LOWER is "backward" (slide left→right).
const NAV_ORDER = ["/tutor", "/library", "/dashboard", "/assessment", "/flashcards", "/settings"];

function getNavIndex(pathname: string): number {
  for (let i = 0; i < NAV_ORDER.length; i++) {
    const route = NAV_ORDER[i];
    if (pathname === route || (route !== "/dashboard" && pathname.startsWith(route + "/"))) {
      return i;
    }
  }
  return -1;
}

export function navTransitionTypes(currentPathname: string, targetHref: string): string[] {
  const currentIdx = getNavIndex(currentPathname);
  const targetIdx = getNavIndex(targetHref);
  if (currentIdx === -1 || targetIdx === -1 || currentIdx === targetIdx) return [];
  return targetIdx > currentIdx ? ["nav-forward"] : ["nav-back"];
}

export const TopNav = memo(function TopNav({ onToggleSidebar }: TopNavProps) {
  const pathname = usePathname();

  const isTutor = pathname === "/tutor" || pathname.startsWith("/tutor/");
  const isLibrary = pathname === "/library" || pathname.startsWith("/library/");
  const isDashboard = pathname === "/dashboard";
  const isAssessment = pathname === "/assessment" || pathname.startsWith("/assessment/");

  return (
    // viewTransitionName anchors this header so it never slides during page transitions
    <header
      style={{ viewTransitionName: "comega-topnav" }}
      className="sticky top-0 w-full max-w-[440px] mx-auto px-4 pt-3.5 pb-2 flex items-center justify-between z-40 select-none pointer-events-none lg:hidden"
    >
      {/* Left: Sidebar Toggle */}
      <button
        onClick={onToggleSidebar}
        className="pointer-events-auto w-8 h-8 rounded-[8px] flex items-center justify-center text-[#A1A1AA] hover:text-[#E5E5E5] hover:bg-white/[0.04] border border-transparent hover:border-white/[0.08] transition-all duration-200 active:scale-95"
        aria-label="Toggle Menu"
      >
        <PanelLeft className="w-4 h-4 stroke-[1.8]" />
      </button>

      {/* Center: Compact Floating Pill Navigation Bar */}
      <nav className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[#171717]/90 backdrop-blur-md border border-white/[0.08] shadow-lg shadow-black/30">
        {/* 1. AI Tutor (Active Comega Sparkle) */}
        <Link
          href="/tutor"
          transitionTypes={navTransitionTypes(pathname, "/tutor")}
          className={`px-3 py-1.5 rounded-full transition-all duration-200 flex items-center justify-center ${
            isTutor
              ? "bg-white/[0.1] text-[#E5E5E5] shadow-sm"
              : "text-[#8E8E9E] hover:text-[#E5E5E5] hover:bg-white/[0.04]"
          }`}
          title="AI Tutor"
        >
          <ComegaIcon className="w-3.5 h-3.5" />
        </Link>

        {/* 2. Study Library */}
        <Link
          href="/library"
          transitionTypes={navTransitionTypes(pathname, "/library")}
          className={`px-3 py-1.5 rounded-full transition-all duration-200 flex items-center justify-center ${
            isLibrary
              ? "bg-white/[0.1] text-[#E5E5E5] shadow-sm"
              : "text-[#8E8E9E] hover:text-[#E5E5E5] hover:bg-white/[0.04]"
          }`}
          title="Study Library"
        >
          <LibraryBig className="w-3.5 h-3.5" />
        </Link>

        {/* 3. Dashboard */}
        <Link
          href="/dashboard"
          transitionTypes={navTransitionTypes(pathname, "/dashboard")}
          className={`px-3 py-1.5 rounded-full transition-all duration-200 flex items-center justify-center ${
            isDashboard
              ? "bg-white/[0.1] text-[#E5E5E5] shadow-sm"
              : "text-[#8E8E9E] hover:text-[#E5E5E5] hover:bg-white/[0.04]"
          }`}
          title="Dashboard"
        >
          <LayoutDashboard className="w-3.5 h-3.5" />
        </Link>

        {/* 4. Skill Assessment */}
        <Link
          href="/assessment"
          transitionTypes={navTransitionTypes(pathname, "/assessment")}
          className={`px-3 py-1.5 rounded-full transition-all duration-200 flex items-center justify-center ${
            isAssessment
              ? "bg-white/[0.1] text-[#E5E5E5] shadow-sm"
              : "text-[#8E8E9E] hover:text-[#E5E5E5] hover:bg-white/[0.04]"
          }`}
          title="Skill Assessment"
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
        </Link>
      </nav>

      {/* Right: Circular Profile Avatar linking to Settings */}
      <Link
        href="/settings"
        transitionTypes={navTransitionTypes(pathname, "/settings")}
        className="pointer-events-auto w-8 h-8 rounded-full overflow-hidden border border-white/[0.12] hover:border-white/30 transition-all duration-200 active:scale-95 shrink-0 bg-[#171717] flex items-center justify-center shadow-sm"
        title="Account & Settings"
      >
        <div className="w-full h-full bg-gradient-to-br from-[#E2E8F0] via-[#CBD5E1] to-[#94A3B8] flex items-center justify-center text-[10px] font-bold text-[#0F172A]">
          AK
        </div>
      </Link>
    </header>
  );
});
