"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import {
  ONBOARDING_SETUP_PATH,
  TERMS_ACCEPT_PATH,
  getDesktopPostAuthRoute,
  isOnboardingCompletedForUser,
  isTermsAcceptedForUser,
} from "@/lib/settings";
import DesktopDotsIntro from "@/components/onboarding/desktop-dots-intro";

declare global {
  interface Window {
    comegaDesktop?: { isDesktop?: boolean; openExternal?: (url: string) => boolean };
  }
}

export default function OnboardingEntry() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const [isDesktop, setIsDesktop] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setIsDesktop(typeof window !== "undefined" && window.comegaDesktop?.isDesktop === true);
  }, []);

  const onboardingComplete = isOnboardingCompletedForUser(user?.id ?? null, user?.user_metadata, user?.created_at);

  // Determine the next destination after dots (or immediately if returning user)
  const nextDestination = (): string => {
    // Non-desktop: browser behavior unchanged — go to tutor
    if (!isDesktop) return "/tutor";

    // Not authenticated: go to sign-in
    if (!user) return "/login";

    // Terms acceptance comes before onboarding on desktop.
    if (!isTermsAcceptedForUser(user.id, user.user_metadata, user.created_at)) return TERMS_ACCEPT_PATH;

    // Authenticated but onboarding incomplete: new setup wizard.
    if (!onboardingComplete) return ONBOARDING_SETUP_PATH;

    // Authenticated and complete: go to tutor
    return "/tutor";
  };

  useEffect(() => {
    // Returning authenticated user with completed onboarding: skip dots, go straight to tutor
    if (loading) return;
    if (user && onboardingComplete && isTermsAcceptedForUser(user.id, user.user_metadata, user.created_at) && pathname === "/onboarding") {
      router.replace("/tutor");
    }
  }, [loading, user, onboardingComplete, pathname, router]);

  useEffect(() => {
    // Desktop: skip the dots intro and go straight to the setup wizard.
    if (loading || !isDesktop || !user || onboardingComplete) return;
    if (isTermsAcceptedForUser(user.id, user.user_metadata, user.created_at) && pathname === "/onboarding") {
      router.replace(ONBOARDING_SETUP_PATH);
    }
  }, [loading, isDesktop, user, onboardingComplete, pathname, router]);

  const handleDotsFinish = () => {
    const dest = nextDestination();
    router.replace(dest);
  };

  // If not mounted yet, show nothing to avoid hydration mismatch
  if (!mounted) return null;

  // Browser guests keep prior behavior; signed-in users follow terms -> setup -> tutor.
  if (!isDesktop) {
    router.replace(user ? getDesktopPostAuthRoute(user.id, user.user_metadata) : "/tutor");
    return null;
  }

  // While loading auth, show nothing (gate handles loading state)
  if (loading) return null;

  // Signed-out desktop users belong on login (gate redirects); never show dots.
  if (!user) return null;

  // Desktop: terms acceptance must happen before the onboarding intro.
  if (user && !isTermsAcceptedForUser(user.id, user.user_metadata, user.created_at)) return null;

  // Desktop: incomplete users go to the setup wizard instead of dots.
  if (user && !onboardingComplete) return null;

  // Dots animation plays first, then navigate
  return (
    <div className="fixed inset-0 bg-[#07060a] z-[100]">
      <DesktopDotsIntro onFinish={handleDotsFinish} />
    </div>
  );
}