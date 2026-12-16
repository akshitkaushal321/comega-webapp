"use client";

import { usePathname } from "next/navigation";
import "./route-transition.css";

const WORKSPACE_PREFIXES = [
  "/tutor",
  "/library",
  "/dashboard",
  "/assessment",
  "/planner",
  "/flashcards",
  "/settings",
];

function isWorkspacePath(pathname: string): boolean {
  return WORKSPACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
  );
}

/**
 * Keyed by pathname so each navigation fades the incoming page in smoothly.
 * Opacity-only animation (no transform/filter) so fixed app chrome inside
 * pages is never affected. Disabled under reduced motion.
 *
 * At the root scope, all workspace routes share one stable key so switching
 * between sections never unmounts WorkspaceShell or TutorChatProvider.
 */
export function RouteTransition({
  children,
  scope = "root",
}: {
  children: React.ReactNode;
  scope?: "root" | "workspace";
}) {
  const pathname = usePathname();
  const transitionKey =
    scope === "root" && isWorkspacePath(pathname)
      ? "/workspace"
      : pathname.startsWith("/tutor")
        ? "/tutor"
        : pathname;
  return (
    <div
      key={transitionKey}
      className={
        scope === "workspace"
          ? "cm-route-transition flex-1 flex flex-col min-h-0"
          : "cm-route-transition"
      }
    >
      {children}
    </div>
  );
}
