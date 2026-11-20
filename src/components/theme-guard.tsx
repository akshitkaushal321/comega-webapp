"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * The public site supports a light theme, but the learning app is dark-only.
 * Force the dark class whenever the user is outside the marketing landing page.
 */
export function ThemeGuard() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname === "/") return;
    const root = document.documentElement;
    root.classList.remove("light");
    root.classList.add("dark");
  }, [pathname]);

  return null;
}
