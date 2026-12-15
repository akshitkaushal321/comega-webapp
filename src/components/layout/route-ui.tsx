"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

/** Browser-tab titles: "Comega | <section>" instead of one generic tagline. */
const SECTION_TITLES: Record<string, string> = {
  "/": "Home",
  "/tutor": "AI Tutor",
  "/library": "Study Library",
  "/dashboard": "Dashboard",
  "/assessment": "Skill Assessment",
  "/flashcards": "AI Flashcards",
  "/planner": "Planner",
  "/settings": "Settings",
  "/download": "Download",
  "/login": "Login",
  "/splash": "Starting",
  "/privacy": "Privacy",
  "/terms": "Terms",
  "/reset-password": "Reset Password",
  "/auth/callback": "Signing In",
};

function sectionTitle(pathname: string): string {
  if (SECTION_TITLES[pathname]) return SECTION_TITLES[pathname];
  // Dynamic routes: /tutor/<id>, /library/<id>, /flashcards/<id>, /assessment/<id>
  const match = Object.keys(SECTION_TITLES)
    .filter((key) => key !== "/" && pathname.startsWith(`${key}/`))
    .sort((a, b) => b.length - a.length)[0];
  return match ? SECTION_TITLES[match] : "Home";
}

/**
 * Sets a per-section document title and plays a thin top progress bar while a
 * section change is in flight — the "refreshing" animation between pages.
 */
export function RouteUI() {
  const pathname = usePathname();
  const [refreshing, setRefreshing] = useState(false);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    document.title = `Comega | ${sectionTitle(pathname)}`;
  }, [pathname]);

  useEffect(() => {
    const onLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a");
      if (!link) return;
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#") || link.target === "_blank") return;
      // The intro animation owns the landing → tutor transition.
      if ((link.textContent || "").includes("Try Comega")) return;

      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;

      setRefreshing(true);
      if (finishTimer.current) clearTimeout(finishTimer.current);
    };
    document.addEventListener("click", onLinkClick, true);
    return () => document.removeEventListener("click", onLinkClick, true);
  }, []);

  useEffect(() => {
    if (!refreshing) return;
    if (finishTimer.current) clearTimeout(finishTimer.current);
    finishTimer.current = setTimeout(() => setRefreshing(false), 420);
    return () => {
      if (finishTimer.current) clearTimeout(finishTimer.current);
    };
  }, [pathname, refreshing]);

  return (
    <div className={`comega-route-bar${refreshing ? " is-active" : ""}`} aria-hidden="true">
      <i />
    </div>
  );
}
