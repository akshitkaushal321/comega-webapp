"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { getStoredOnboarding } from "@/lib/settings";
import DesktopDotsIntro from "@/components/onboarding/desktop-dots-intro";

declare global {
  interface Window {
    comegaDesktop?: { isDesktop?: boolean };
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

  // Non-desktop: browser behavior unchanged — go straight to tutor.
  // (Redirects must live in an effect, never during render.)
  useEffect(() => {
    if (mounted && !isDesktop) {
      router.replace("/tutor");
    }
  }, [mounted, isDesktop, router]);

  const onboarding = getStoredOnboarding();
  const onboardingComplete = Boolean(onboarding.completed);

  // Determine the next destination after dots (or immediately if returning user)
  const nextDestination = (): string => {
    // Non-desktop: browser behavior unchanged — go to tutor
    if (!isDesktop) return "/tutor";

    // Not authenticated: go to sign-in
    if (!user) return "/login";

    // Authenticated but onboarding incomplete: first missing step
    if (!onboarding.completed) {
      if (!onboarding.name) return "/onboarding/name";
      if (!onboarding.goal) return "/onboarding/goals";
    }

    // Authenticated and complete: go to tutor
    return "/tutor";
  };

  useEffect(() => {
    // Returning authenticated user with completed onboarding: skip dots, go straight to tutor
    if (loading) return;
    if (user && onboardingComplete && pathname === "/onboarding") {
      router.replace("/tutor");
    }
  }, [loading, user, onboardingComplete, pathname, router]);

  const handleDotsFinish = () => {
    const dest = nextDestination();
    router.replace(dest);
  };

  // If not mounted yet, show nothing to avoid hydration mismatch
  if (!mounted) return null;

  // If not desktop, the effect above redirects to tutor
  if (!isDesktop) {
    return null;
  }

  // While loading auth, show nothing (gate handles loading state)
  if (loading) return null;

  // Dots animation plays first, then navigate
  return (
    <div className="fixed inset-0 bg-[#07060a] z-[100]">
      <DesktopDotsIntro onFinish={handleDotsFinish} />
    </div>
  );
}