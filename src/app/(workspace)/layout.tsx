// Pure Server Component — no "use client" here.
// All interactive bits (sidebar, topbar, drawer, modal) live in WorkspaceShell.
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { SplashScreen } from "@/components/layout/splash-screen";
import type { ReactNode } from "react";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen bg-[#121212] text-[#F3F4F6] flex flex-col selection:bg-white/20 selection:text-white font-sans lg:pl-[264px]">
      <SplashScreen />
      <WorkspaceShell>
        <main className="workspace-main relative z-10 flex-1 flex flex-col w-full max-w-[1400px] mx-auto">
          {children}
        </main>
      </WorkspaceShell>
    </div>
  );
}
