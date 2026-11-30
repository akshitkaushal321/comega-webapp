"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { applyThemeAndAppearance, getStoredPreferences } from "@/lib/settings";

/**
 * The public landing page owns its own theme. Workspace routes apply the
 * user's saved appearance preferences (dark by default).
 */
export function ThemeGuard() {
  const pathname = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    if (pathname === "/") {
      root.classList.remove("dark");
      return;
    }
    applyThemeAndAppearance(getStoredPreferences());
  }, [pathname]);

  return null;
}
