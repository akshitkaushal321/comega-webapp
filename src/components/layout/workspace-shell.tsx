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

/** Slim offline notice (workspace-wide). Data keeps working locally and syncs later. */
function OfflineBanner() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (online) return null;
  return (
    <div
      role="status"
      className="fixed left-1/2 top-3 z-[60] -translate-x-1/2 rounded-full border border-[#E8C65A]/25 bg-[#17150e]/95 px-3.5 py-1.5 text-[12px] font-normal text-[#E8C65A] shadow-lg backdrop-blur-xl"
    >
      You’re offline — changes save on this device and sync when you reconnect.
    </div>
  );
}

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
      <OfflineBanner />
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
