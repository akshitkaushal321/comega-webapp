"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { saveOnboarding, getStoredOnboarding } from "@/lib/settings";
import ThreeStage from "@/components/onboarding/three-stage";

export default function NamePage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const startedRef = useRef(false);
  const pulseRef = useRef<(value: number) => void>(() => {});

  const [name, setName] = useState("");
  const [previewVisible, setPreviewVisible] = useState(false);

  const [isDesktop] = useState(
    () => typeof window !== "undefined" && window.comegaDesktop?.isDesktop === true,
  );

  const onboarding = getStoredOnboarding();

  useEffect(() => {
    if (startedRef.current || !inputRef.current) return;
    startedRef.current = true;
    inputRef.current.focus();
  }, []);

  // Declared before use to avoid temporal dead zone
  const handleContinue = useCallback(() => {
    if (!name.length) return;
    saveOnboarding({ name });
    pulseRef.current(0.6);
    if (isDesktop) {
      router.replace("/onboarding/goals");
    } else {
      router.replace("/tutor");
    }
  }, [name, router, isDesktop]);

  const handleNameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value.trim());
    pulseRef.current(0.5);
    setPreviewVisible(true);
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (name.length > 0) handleContinue();
      } else if (e.key === "Escape") {
        e.preventDefault();
        router.back();
      }
    },
    [name, handleContinue, router],
  );

  const handleSkip = useCallback(() => {
    saveOnboarding({ name });
    if (isDesktop) {
      router.replace("/onboarding/goals");
    } else {
      router.replace("/tutor");
    }
  }, [name, router, isDesktop]);

  const handleBack = useCallback(() => {
    router.back();
  }, [router]);

  return (
    <div className="fixed inset-0 bg-[#07060a] text-[#f6f3f7] font-sans overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="fixed top-0 left-0 right-0 z-50 px-5 sm:px-8 lg:px-12 h-16 flex items-center justify-between">
        <div className="font-serif text-xl font-bold tracking-tight">C<span className="text-[#ff2d8a]">omega</span></div>
        <button
          onClick={handleSkip}
          className="bg-[#9a93a6]/10 border border-white/10 text-[#f6f3f7] px-6 py-2.5 rounded-full text-sm font-medium transition-all hover:bg-[#9a93a6]/20 hover:border-[#ff2d8a]"
        >
          Skip
        </button>
      </div>

      <div className="fixed top-16 left-0 right-0 z-40 px-5 sm:px-8 lg:px-12 h-10 flex items-center justify-between gap-3">
        <div className="text-xs sm:text-sm font-medium text-[#9a93a6] whitespace-nowrap">Step 1 of 2 &nbsp;·&nbsp; Your profile</div>
        <div className="flex-1 sm:flex-none sm:w-[200px] lg:w-[320px] h-[4px] bg-[#1a191e] rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-[#ff2d8a] to-[#ff6fb0] w-[50%] shadow-[0_0_16px_rgba(255,45,138,0.35)] rounded-full transition-all duration-500" />
        </div>
        <div className="text-xs sm:text-sm font-bold text-[#ff6fb0] whitespace-nowrap">50% complete</div>
      </div>

      <main className="flex-none lg:flex-1 px-5 sm:px-8 lg:px-12 pt-28 lg:pt-32 flex flex-col lg:flex-row items-stretch lg:items-center justify-start lg:justify-center max-w-[1200px] mx-auto w-full gap-8 lg:gap-16 pb-10 lg:pb-0">
        {/* Left Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="text-xs font-bold uppercase tracking-widest text-[#ff6fb0] mb-4">Get started</div>
          <h1 className="font-serif text-[32px] sm:text-[40px] lg:text-[48px] font-bold leading-[1.05] tracking-tight mb-3">
            Let&#39;s get to know you.<br />
            <span className="italic text-[#ff6fb0]">What&rsquo;s your name?</span>
          </h1>
          <p className="text-[#9a93a6] text-base lg:text-lg leading-[1.6] mb-8 max-w-[420px]">
            We&rsquo;ll use it to personalize your study space.
          </p>

          <div className="relative mb-2">
            <input
              ref={inputRef}
              type="text"
              maxLength={40}
              value={name}
              onChange={handleNameChange}
              onKeyDown={handleKeyDown}
              placeholder="e.g. Akshit"
              className="w-full max-w-[460px] bg-[#9a93a6]/5 border border-white/10 text-[#f6f3f7] font-serif text-[24px] lg:text-[34px] font-bold px-5 py-4 lg:px-6 lg:py-5 rounded-[20px] outline-none placeholder-[#9a93a6]/45 placeholder-italic focus:border-[#ff2d8a] focus:shadow-[0_0_24px_rgba(255,45,138,0.25)] transition-all"
            />
          </div>
          <div className="hidden sm:block text-xs text-[#9a93a6] mb-8 tracking-widest">
            Press <span className="font-semibold text-[#f6f3f7]">Enter</span> to continue &middot; <span className="font-semibold text-[#f6f3f7]">Esc</span> to go back
          </div>

          <div className="flex gap-3">
            <button
              onClick={handleBack}
              className="flex-1 h-[56px] rounded-full border border-white/10 text-[#f6f3f7] text-sm font-medium transition-all hover:border-[#ff2d8a] hover:bg-[#ff2d8a]/10"
            >
              Back
            </button>
            <button
              onClick={handleContinue}
              disabled={name.length === 0}
              className="flex-1 h-[56px] bg-[#ffffff] text-[#07060a] rounded-full text-sm font-medium shadow-[0_0_24px_rgba(255,45,138,0.35)] transition-all hover:-translate-y-[1px] hover:shadow-[0_0_32px_rgba(255,45,138,0.45)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Continue
            </button>
          </div>
        </div>

        {/* Right Column - Stage */}
        <div className="w-full flex-none h-[300px] sm:h-[360px] lg:w-auto lg:flex-[0_0_480px] lg:h-[560px] relative flex items-center justify-center flex-col">
          <ThreeStage
            className="w-full h-full rounded-[24px] bg-white/2 border border-white/10 relative"
            pulse={0}
            onPulseReady={(fn) => {
              pulseRef.current = fn;
            }}
          />
          <div
            className={`absolute inset-[12px] lg:inset-[24px] z-5 flex items-center justify-center flex-col gap-3 p-5 lg:p-8 pointer-events-none rounded-[24px] bg-[#111113]/5 border border-white/10 backdrop-blur-[16px] shadow-[0_20px_40px_rgba(0,0,0,0.35)] transition-all duration-400 ease-out ${previewVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-[10px]"}`}
          >
            <div className="font-serif text-[22px] text-[#f6f3f7] leading-[1.3] text-center">
              Hey, <span className="italic font-bold text-[#55C98A]">{name || "you"}</span>
            </div>
            <div className="text-[#A1A1AA] text-xs text-center">
              {name ? `${name}&rsquo;s study space is getting ready&hellip;` : "Your study space is getting ready&hellip;"}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}