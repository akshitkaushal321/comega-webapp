// Pure Server Component — no "use client" here.
// All interactive bits (sidebar, topbar, drawer, modal) live in WorkspaceShell.
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { CodeRunnerProvider } from "@/components/code-runner";
import { RouteTransition } from "@/components/layout/route-transition";
import type { ReactNode } from "react";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="workspace-root relative min-h-screen bg-[#050505] text-[#F3F4F6] flex flex-col selection:bg-white/20 selection:text-white font-sans">
      <WorkspaceShell>
        <main className="workspace-main relative z-10 flex-1 flex flex-col w-full max-w-[1400px] mx-auto">
          <CodeRunnerProvider>
            <RouteTransition scope="workspace">{children}</RouteTransition>
          </CodeRunnerProvider>
        </main>
      </WorkspaceShell>
    </div>
  );
}
