"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { getStoredOnboarding } from "@/lib/settings";

declare global { interface Window { comegaDesktop?: { isDesktop?: boolean } } }

/** Enforce account-only entry inside Electron; browser behavior stays unchanged. */
export function DesktopEntryGate({ children }: { children: React.ReactNode }) {
  const desktop = typeof window !== "undefined" && window.comegaDesktop?.isDesktop === true;
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const onboarding = getStoredOnboarding();

  useEffect(() => {
    if (!desktop || loading) return;
    // Let the /onboarding page handle its own navigation flow
    if (pathname === "/onboarding" || pathname.startsWith("/onboarding/")) return;

    // Determine the correct destination for desktop users
    let target: string;
    if (!user) {
      target = "/login";
    } else if (!onboarding.completed) {
      // Resume from first incomplete step
      if (!onboarding.name) target = "/onboarding/name";
      else if (!onboarding.goal) target = "/onboarding/goals";
      else target = "/tutor";
    } else {
      target = "/tutor";
    }

    const isLoginPath = pathname === "/login";
    const isTutorPath = pathname === "/tutor";
    const isOnboardingPath = pathname.startsWith("/onboarding");

    // Redirect if not on the correct path
    if (target === "/login" && !isLoginPath) {
      router.replace("/login");
      return;
    }
    if (target === "/tutor" && !isTutorPath && !isOnboardingPath) {
      router.replace("/tutor");
      return;
    }
    if (target.startsWith("/onboarding") && pathname !== target) {
      router.replace(target);
      return;
    }
  }, [desktop, loading, pathname, router, user, onboarding.completed, onboarding.name, onboarding.goal]);

  if (desktop && loading) {
    return <div className="grid min-h-screen place-items-center bg-[#0b0b0c] text-white" aria-label="Checking Comega session"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  }
  return children;
}