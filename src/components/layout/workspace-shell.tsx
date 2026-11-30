"use client";

import { useState, useCallback, useEffect } from "react";
import dynamic from "next/dynamic";
import { TopNav } from "@/components/layout/top-nav";
import { DrawerMenu } from "@/components/layout/drawer-menu";
import { DesktopSidebar } from "@/components/layout/desktop-sidebar";
import { purgeLegacyStarterData } from "@/lib/starter-data";
import { TutorChatProvider } from "@/components/tutor/tutor-chat-context";
import type { ReactNode } from "react";

// Lazy-load the welcome modal — it's large and only shown on demand
const WelcomeModal = dynamic(
  () =>
    import("@/components/layout/welcome-modal").then((m) => ({
      default: m.WelcomeModal,
    })),
  { ssr: false }
);

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isWelcomeOpen, setIsWelcomeOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // One-time localStorage purge — clears stale mock/demo subjects on first load
  useEffect(() => {
    purgeLegacyStarterData();
  }, []);

  // Global cursor-following spotlight for .cm-spot cards (one listener only).
  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const el = target.closest?.(".cm-spot") as HTMLElement | null;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      el.style.setProperty("--my", `${event.clientY - rect.top}px`);
    };
    document.addEventListener("pointermove", onPointerMove);
    return () => document.removeEventListener("pointermove", onPointerMove);
  }, []);

  const handleOpenDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const handleCloseDrawer = useCallback(() => setIsDrawerOpen(false), []);
  const handleOpenWelcome = useCallback(() => setIsWelcomeOpen(true), []);
  const handleCloseWelcome = useCallback(() => setIsWelcomeOpen(false), []);
  const handleToggleSidebar = useCallback(() => setIsSidebarCollapsed((v) => !v), []);

  return (
    <TutorChatProvider>
      <DesktopSidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
      />

      <TopNav
        onToggleSidebar={handleOpenDrawer}
        onOpenWelcomeModal={handleOpenWelcome}
      />

      <DrawerMenu
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
        onOpenWelcome={handleOpenWelcome}
      />

      {/* Only render portal when open — avoids mounting the heavy modal tree at all */}
      {isWelcomeOpen && (
        <WelcomeModal
          isOpen={isWelcomeOpen}
          onClose={handleCloseWelcome}
        />
      )}

      <div
        className={`workspace-content-shell relative flex-1 flex flex-col transition-[margin] duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isSidebarCollapsed ? "lg:ml-[68px] sidebar-collapsed" : "lg:ml-[264px]"
        }`}
      >
        {children}
      </div>
    </TutorChatProvider>
  );
}
