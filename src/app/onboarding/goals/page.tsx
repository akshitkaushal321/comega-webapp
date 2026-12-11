"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { saveOnboarding, getStoredOnboarding } from "@/lib/settings";
import ThreeStage from "@/components/onboarding/three-stage";

export default function GoalsPage() {
  const router = useRouter();
  const pulseRef = useRef<(value: number) => void>(() => {});

  const [selectedGoal, setSelectedGoal] = useState<string | null>(null);
  const [selectedDaily, setSelectedDaily] = useState("30m");
  const [previewVisible, setPreviewVisible] = useState(false);

  const [isDesktop] = useState(
    () => typeof window !== "undefined" && window.comegaDesktop?.isDesktop === true,
  );

  const onboarding = getStoredOnboarding();

  const goalLabels: Record<string, string> = {
    school: "School exams",
    college: "College",
    competitive: "Competitive exams",
    skills: "Skill development",
  };

  const goalSubs: Record<string, string> = {
    school: "Board exams, midterms and finals prep",
    college: "University courses and degree support",
    competitive: "Entrance tests and certification prep",
    skills: "Learn new skills at your own pace",
  };

  const goalIcons: Record<string, string> = {
    school: "📖",
    college: "🎓",
    competitive: "🎯",
    skills: "✨",
  };

  useEffect(() => {
    // Restore previous selection if returning
    if (onboarding.goal && !selectedGoal) {
      setSelectedGoal(onboarding.goal);
    }
    if (onboarding.dailyGoal && !selectedDaily) {
      setSelectedDaily(onboarding.dailyGoal);
    }
  }, [onboarding.goal, onboarding.dailyGoal, selectedGoal, selectedDaily]);

  const selectGoal = useCallback((goal: string) => {
    setSelectedGoal(goal);
    pulseRef.current(0.5);
    setPreviewVisible(true);
  }, []);

  const selectDaily = useCallback((daily: string) => {
    setSelectedDaily(daily);
    pulseRef.current(0.3);
  }, []);

  const handleFinish = useCallback(() => {
    if (!selectedGoal) return;
    saveOnboarding({
      goal: selectedGoal,
      dailyGoal: selectedDaily,
      completed: true,
    });
    pulseRef.current(0.6);
    if (isDesktop) {
      router.replace("/tutor");
    } else {
      router.replace("/tutor");
    }
  }, [selectedGoal, selectedDaily, router, isDesktop]);

  const handleBack = useCallback(() => {
    router.back();
  }, [router]);

  const handleSkip = useCallback(() => {
    saveOnboarding({
      goal: selectedGoal || "general",
      dailyGoal: selectedDaily,
      completed: true,
    });
    if (isDesktop) {
      router.replace("/tutor");
    } else {
      router.replace("/tutor");
    }
  }, [selectedGoal, selectedDaily, router, isDesktop]);

  // Keyboard shortcuts: 1-4 select goals, Enter = finish, Esc/Backspace = back
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key >= "1" && e.key <= "4") {
        e.preventDefault();
        const goals = ["school", "college", "competitive", "skills"];
        selectGoal(goals[parseInt(e.key) - 1]);
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (!selectedGoal) return;
        handleFinish();
      }
      if (e.key === "Escape" || e.key === "Backspace") {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectGoal, selectedGoal, handleFinish, handleBack]);

  return (
    <div className="fixed inset-0 bg-[#07060a] text-[#f6f3f7] font-sans overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="fixed top-0 left-0 right-0 z-50 px-5 sm:px-8 lg:px-12 h-16 flex items-center justify-between">
        <div className="font-serif text-xl font-bold tracking-tight">C<span className="text-[#ff2d8a]">omega</span></div>
        <div className="flex gap-2 sm:gap-3">
          <button
            onClick={handleBack}
            className="h-[40px] px-4 lg:px-5 rounded-full border border-white/10 text-[#f6f3f7] text-xs font-medium transition-all hover:border-[#ff2d8a] hover:bg-[#ff2d8a]/10"
          >
            Back
          </button>
          <button
            onClick={handleSkip}
            className="bg-[#9a93a6]/10 border border-white/10 text-[#f6f3f7] px-4 lg:px-6 py-2.5 rounded-full text-sm font-medium transition-all hover:bg-[#9a93a6]/20 hover:border-[#ff2d8a]"
          >
            Skip
          </button>
        </div>
      </div>

      <div className="fixed top-16 left-0 right-0 z-40 px-5 sm:px-8 lg:px-12 h-10 flex items-center justify-between gap-3">
        <div className="text-xs sm:text-sm font-medium text-[#9a93a6] whitespace-nowrap">Step 2 of 2 &nbsp;·&nbsp; Your goals</div>
        <div className="flex-1 sm:flex-none sm:w-[200px] lg:w-[320px] h-[4px] bg-[#1a191e] rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-[#ff2d8a] to-[#ff6fb0] w-[100%] shadow-[0_0_16px_rgba(255,45,138,0.35)] rounded-full transition-all duration-500" />
        </div>
        <div className="text-xs sm:text-sm font-bold text-[#ff6fb0] whitespace-nowrap">100% complete</div>
      </div>

      <main className="flex-none lg:flex-1 px-5 sm:px-8 lg:px-12 pt-28 lg:pt-32 flex flex-col lg:flex-row items-stretch lg:items-center justify-start lg:justify-center max-w-[1200px] mx-auto w-full gap-8 lg:gap-16 pb-10 lg:pb-0">
        {/* Left Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="text-xs font-bold uppercase tracking-widest text-[#ff6fb0] mb-4">Tell us your goal</div>
          <h1 className="font-serif text-[32px] sm:text-[40px] lg:text-[48px] font-bold leading-[1.05] tracking-tight mb-3">
            What are you preparing for?<br />
            <span className="italic text-[#ff6fb0]">Pick one.</span>
          </h1>
          <p className="text-[#9a93a6] text-base lg:text-lg leading-[1.6] mb-8 max-w-[440px]">
            You can change it anytime from Settings.
          </p>

          <div className="grid grid-cols-2 gap-3 lg:gap-4 mb-8">
            {[
              { id: "school", title: "School exams", desc: "Board exams, midterms and finals prep" },
              { id: "college", title: "College", desc: "University courses and degree support" },
              { id: "competitive", title: "Competitive exams", desc: "Entrance tests and certification prep" },
              { id: "skills", title: "Skill development", desc: "Learn new skills at your own pace" },
            ].map((g) => (
              <button
                key={g.id}
                onClick={() => selectGoal(g.id)}
                className={`flex flex-col gap-3 p-4 lg:p-5 rounded-[20px] border transition-all hover:border-[#ff2d8a] hover:bg-[#ff2d8a]/06 cursor-pointer focus:outline-none ${
                  selectedGoal === g.id
                    ? "border-[#ff2d8a] bg-[#ff2d8a]/12 shadow-[0_0_32px_rgba(255,45,138,0.25)]"
                    : "bg-[#9a93a6]/5 border-white/10"
                }`}
              >
                <div className={`w-9 h-9 lg:w-[40px] lg:h-[40px] rounded-[12px] bg-white/8 flex items-center justify-center text-[18px] lg:text-[20px] ${
                  selectedGoal === g.id ? "text-[#ff2d8a] bg-[#ff2d8a]/18" : "text-[#ff6fb0]"
                }`}>
                  {goalIcons[g.id]}
                </div>
                <h3 className="font-serif text-[16px] sm:text-[18px] lg:text-[20px] font-bold text-[#f6f3f7] leading-tight">{g.title}</h3>
                <p className="text-[#9a93a6] text-xs sm:text-sm leading-[1.5]">{g.desc}</p>
                <div className="w-[20px] h-[20px] rounded-full border-2 transition-all duration-200 flex items-center justify-center">
                  {selectedGoal === g.id ? (
                    <span className="w-[20px] h-[20px] rounded-full border-2 bg-[#ff2d8a] border-[#ff2d8a] flex items-center justify-center">
                      <span className="text-[#07060a] text-[10px] font-bold">✓</span>
                    </span>
                  ) : (
                    <span className="w-[20px] h-[20px] rounded-full border-2 border-white/10 bg-transparent" />
                  )}
                </div>
              </button>
            ))}
          </div>

          <div className="mb-8">
            <label className="text-xs font-bold uppercase tracking-widest text-[#ff6fb0] block mb-3">
              Daily study goal
            </label>
            <div className="flex gap-3 flex-wrap">
              {["30m", "1h", "2h", "custom"].map((d) => (
                <button
                  key={d}
                  onClick={() => selectDaily(d)}
                  className={`px-5 py-2.5 rounded-full border text-sm font-medium transition-all whitespace-nowrap ${
                    selectedDaily === d
                      ? "border-[#ff2d8a] bg-[#ff2d8a]/14 text-[#ff6fb0]"
                      : "border-white/10 bg-[#9a93a6]/5 text-[#f6f3f7]"
                  } hover:border-[#ff2d8a] hover:bg-[#ff2d8a]/08`}
                >
                  {d === "30m" ? "30 min" : d === "1h" ? "1 hour" : d === "2h" ? "2 hours" : "Custom"}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={handleBack}
              className="flex-1 h-[56px] rounded-full border border-white/10 text-[#f6f3f7] text-sm font-medium transition-all hover:border-[#ff2d8a] hover:bg-[#ff2d8a]/10"
            >
              Back
            </button>
            <button
              onClick={handleFinish}
              disabled={!selectedGoal}
              className="flex-1 h-[56px] bg-[#ffffff] text-[#07060a] rounded-full text-sm font-medium shadow-[0_0_24px_rgba(255,45,138,0.35)] transition-all hover:-translate-y-[1px] hover:shadow-[0_0_32px_rgba(255,45,138,0.45)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Finish setup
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
              Ready to <span className="italic font-bold text-[#55C98A]">{selectedGoal ? goalLabels[selectedGoal] : "study"}</span>?
            </div>
            <div className="text-[#A1A1AA] text-xs text-center">
              {selectedGoal ? goalSubs[selectedGoal] : "Your personalised space awaits."}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}