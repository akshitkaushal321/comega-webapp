"use client";

import { useState, useCallback, useEffect } from "react";
import dynamic from "next/dynamic";
import { TopNav } from "@/components/layout/top-nav";
import { DrawerMenu } from "@/components/layout/drawer-menu";
import { DesktopSidebar } from "@/components/layout/desktop-sidebar";
import { DesktopTopbar } from "@/components/layout/desktop-topbar";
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

  // One-time localStorage purge — clears stale mock/demo subjects on first load
  useEffect(() => {
    purgeLegacyStarterData();
  }, []);

  const handleOpenDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const handleCloseDrawer = useCallback(() => setIsDrawerOpen(false), []);
  const handleOpenWelcome = useCallback(() => setIsWelcomeOpen(true), []);
  const handleCloseWelcome = useCallback(() => setIsWelcomeOpen(false), []);

  return (
    <TutorChatProvider>
      <DesktopSidebar onOpenWelcome={handleOpenWelcome} />
      <DesktopTopbar />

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

      {children}
    </TutorChatProvider>
  );
}
