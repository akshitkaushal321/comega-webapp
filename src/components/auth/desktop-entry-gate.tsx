"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  ONBOARDING_SETUP_PATH,
  TERMS_ACCEPT_PATH,
  clearGuestSkip,
  hasGuestSkip,
  isOnboardingCompletedForUser,
  isTermsAcceptedForUser,
} from "@/lib/settings";

declare global { interface Window { comegaDesktop?: { isDesktop?: boolean; openExternal?: (url: string) => boolean } } }

/** Public marketing/legal routes where signed-in browser users are not forced along. */
const PUBLIC_BROWSER_PATHS = new Set(["/", "/download", "/privacy", "/terms", "/reset-password", "/splash"]);

/**
 * Enforce the first-run flow: always inside Electron, and in the browser once
 * signed in (guest browsing is unchanged):
 * login -> terms acceptance -> onboarding -> tutor.
 * Completed steps are skipped on later launches.
 */
export function DesktopEntryGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const userId = user?.id ?? null;
  // Detect Electron only after mount so the first client render matches the
  // server render (desktop=false) — no hydration tree regeneration in the app.
  const [mounted, setMounted] = useState(false);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    setMounted(true);
    setDesktop(window.comegaDesktop?.isDesktop === true);
  }, []);
  const termsAccepted = isTermsAcceptedForUser(user?.id ?? null, user?.user_metadata, user?.created_at);
  const onboardingCompleted = isOnboardingCompletedForUser(user?.id ?? null, user?.user_metadata, user?.created_at);

  useEffect(() => {
    if (!mounted || loading) return;
    // Browser guests keep existing behavior; Electron always enforces login.
    if (!userId && !desktop) return;
    if (!desktop && PUBLIC_BROWSER_PATHS.has(pathname)) return;

    if (userId) clearGuestSkip();

    // Guest skip (login "Skip for now"): enter the app this session without
    // an account. Account-only steps (terms/setup) still require sign-in.
    if (
      !userId &&
      desktop &&
      hasGuestSkip() &&
      pathname !== TERMS_ACCEPT_PATH &&
      pathname !== ONBOARDING_SETUP_PATH &&
      !pathname.startsWith("/onboarding")
    ) {
      return;
    }

    let target: string;
    if (!userId) {
      target = "/login";
    } else if (!termsAccepted) {
      target = TERMS_ACCEPT_PATH;
    } else if (!onboardingCompleted) {
      target = ONBOARDING_SETUP_PATH;
    } else {
      target = "/tutor";
    }

    if (target === "/login") {
      if (pathname !== "/login") router.replace("/login");
      return;
    }

    if (target === TERMS_ACCEPT_PATH) {
      if (pathname !== TERMS_ACCEPT_PATH) router.replace(TERMS_ACCEPT_PATH);
      return;
    }

    // Inside onboarding (dots intro / name / goals), let those pages own step
    // navigation. Terms and login above still take precedence, so onboarding
    // cannot be used to bypass acceptance.
    if (target.startsWith("/onboarding")) {
      if (!pathname.startsWith("/onboarding")) router.replace(target);
      return;
    }

    // Completed users may use every workspace route (tutor, settings,
    // library, dashboard, ...). Only login/terms/onboarding are gated above.
    return;
  }, [
    mounted,
    desktop,
    loading,
    pathname,
    router,
    userId,
    termsAccepted,
    onboardingCompleted,
  ]);

  if (mounted && desktop && loading) {
    return <div className="grid min-h-screen place-items-center bg-black text-white" aria-label="Checking Comega session"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  }
  return children;
}
