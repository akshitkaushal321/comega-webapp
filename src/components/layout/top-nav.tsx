"use client";

import { memo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  ClipboardCheck,
  Layers3,
  LayoutDashboard,
  LibraryBig,
  PanelLeft,
} from "lucide-react";
import { ComegaIcon } from "@/components/ui/comega-icons";

interface TopNavProps {
  onToggleSidebar?: () => void;
  onOpenWelcomeModal?: () => void;
}

// Ordered left-to-right — used to compute nav direction for slide transitions.
// A nav item whose index is HIGHER than the current route is "forward" (slide right→left).
// A nav item whose index is LOWER is "backward" (slide left→right).
const NAV_ORDER = ["/tutor", "/library", "/dashboard", "/assessment", "/flashcards", "/planner", "/settings"];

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

const MOBILE_NAV_ITEMS = [
  { href: "/tutor", title: "AI Tutor", Icon: ComegaIcon },
  { href: "/library", title: "Study Library", Icon: LibraryBig },
  { href: "/dashboard", title: "Dashboard", Icon: LayoutDashboard },
  { href: "/assessment", title: "Skill Assessment", Icon: ClipboardCheck },
  { href: "/flashcards", title: "Flashcards", Icon: Layers3 },
  { href: "/planner", title: "Planner", Icon: CalendarDays },
];

export const TopNav = memo(function TopNav({ onToggleSidebar }: TopNavProps) {
  const pathname = usePathname();

  const isActive = (href: string) =>
    pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));

  return (
    // viewTransitionName anchors this header so it never slides during page transitions
    <header
      style={{ viewTransitionName: "comega-topnav" }}
      className="sticky top-0 w-full max-w-[440px] mx-auto px-3 sm:px-4 pt-[calc(12px+env(safe-area-inset-top))] pb-2 flex items-center justify-between gap-1.5 z-40 select-none pointer-events-none lg:hidden"
    >
      {/* Left: Sidebar Toggle */}
      <button
        onClick={onToggleSidebar}
        className="pointer-events-auto w-10 h-10 shrink-0 rounded-[8px] flex items-center justify-center text-[#A1A1AA] hover:text-[#E5E5E5] hover:bg-white/[0.04] border border-transparent hover:border-white/[0.08] transition-all duration-200 active:scale-95"
        aria-label="Toggle Menu"
      >
        <PanelLeft className="w-4 h-4 stroke-[1.8]" />
      </button>

      {/* Center: Compact Floating Pill Navigation Bar — all primary destinations */}
      <nav className="pointer-events-auto flex min-w-0 items-center gap-0.5 p-1 rounded-full bg-[#171717]/90 backdrop-blur-md border border-white/[0.08] shadow-lg shadow-black/30">
        {MOBILE_NAV_ITEMS.map(({ href, title, Icon }) => (
          <Link
            key={href}
            href={href}
            transitionTypes={navTransitionTypes(pathname, href)}
            className={`flex h-10 w-7 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
              isActive(href)
                ? "bg-white/[0.1] text-[#E5E5E5] shadow-sm"
                : "text-[#8E8E9E] hover:text-[#E5E5E5] hover:bg-white/[0.04]"
            }`}
            title={title}
            aria-label={title}
            aria-current={isActive(href) ? "page" : undefined}
          >
            <Icon className="w-3.5 h-3.5" />
          </Link>
        ))}
      </nav>

      {/* Right: Circular Profile Avatar linking to Settings */}
      <Link
        href="/settings"
        transitionTypes={navTransitionTypes(pathname, "/settings")}
        className="pointer-events-auto w-10 h-10 shrink-0 rounded-full overflow-hidden border border-white/[0.12] hover:border-white/30 transition-all duration-200 active:scale-95 bg-[#171717] flex items-center justify-center shadow-sm"
        title="Account & Settings"
        aria-label="Account & Settings"
      >
        <div className="w-full h-full bg-gradient-to-br from-[#E2E8F0] via-[#CBD5E1] to-[#94A3B8] flex items-center justify-center text-[10px] font-bold text-[#0F172A]">
          AK
        </div>
      </Link>
    </header>
  );
});
