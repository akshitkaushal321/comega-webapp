"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { ONBOARDING_COPY, ONBOARDING_SUBJECTS, type OnboardingOption } from "@/lib/onboarding-config";
import {
  isOnboardingCompletedForUser,
  isTermsAcceptedForUser,
  saveOnboarding,
  saveOnboardingToAccount,
  type OnboardingAnswers,
} from "@/lib/settings";
import "./onboarding-setup.css";

declare global {
  interface Window {
    comegaDesktop?: { isDesktop?: boolean; openExternal?: (url: string) => boolean };
  }
}

const TICK_PATH = "M3.5 8.5l3 3 6-7";

function Tick({ checked }: { checked: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 fill-none stroke-white transition-all duration-300 motion-reduce:transition-none"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ strokeDasharray: 20, strokeDashoffset: checked ? 0 : 20 }}
      aria-hidden="true"
    >
      <path d={TICK_PATH} />
    </svg>
  );
}

export default function OnboardingSetupPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [customSubjects, setCustomSubjects] = useState<string[]>([]);
  const [customInput, setCustomInput] = useState("");
  const [level, setLevel] = useState("");
  const [goal, setGoal] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const finishingRef = useRef(false);

  const userId = user?.id ?? null;
  const termsAccepted = isTermsAcceptedForUser(userId, user?.user_metadata, user?.created_at);
  const onboardingCompleted = isOnboardingCompletedForUser(userId, user?.user_metadata, user?.created_at);

  useEffect(() => {
    setMounted(true);
    setIsDesktop(typeof window !== "undefined" && window.comegaDesktop?.isDesktop === true);
  }, []);

  useEffect(() => {
    if (!mounted || loading || !userId) return;
    if (isOnboardingCompletedForUser(userId, user?.user_metadata, user?.created_at)) {
      router.replace("/tutor");
      return;
    }
    // Desktop gate owns the terms redirect; never flash the wizard before it.
    if (isDesktop && !isTermsAcceptedForUser(userId, user?.user_metadata, user?.created_at)) {
      router.replace("/terms/accept");
    }
  }, [mounted, loading, isDesktop, user, userId, router]);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [stepIndex, mounted]);

  if (!mounted || loading) {
    return <div className="min-h-screen bg-black" aria-label="Checking Comega session" />;
  }

  if (!user) {
    return (
      <main className="grid min-h-screen place-items-center bg-black px-6 text-[#f5f5f5]">
        <div className="text-center">
          <p className="text-[15px] text-[#8a8a90]">Sign in to set up your tutor.</p>
          <Link
            href="/login"
            className="mt-5 inline-flex h-11 items-center rounded-xl bg-[#f5f5f5] px-5 text-[14.5px] font-semibold text-[#0a0a0a]"
          >
            Go to login
          </Link>
        </div>
      </main>
    );
  }

  // Desktop: gate sends unaccepted users to terms; show a black screen meanwhile.
  if (isDesktop && !termsAccepted) return <div className="min-h-screen bg-black" />;
  // Already completed: effect above redirects to the tutor.
  if (onboardingCompleted) return <div className="min-h-screen bg-black" />;

  const valid =
    stepIndex === 0 ? selectedSubjects.length > 0 : stepIndex === 1 ? level !== "" : goal !== "";

  const toggleSubject = (name: string, checked: boolean) => {
    setSelectedSubjects((prev) =>
      checked ? (prev.includes(name) ? prev : [...prev, name]) : prev.filter((item) => item !== name)
    );
  };

  const addCustomSubject = () => {
    const raw = customInput.trim();
    if (!raw) return;
    const all = [...ONBOARDING_SUBJECTS, ...customSubjects];
    const existing = all.find((item) => item.toLowerCase() === raw.toLowerCase());
    const name = existing ?? raw;
    if (!existing) setCustomSubjects((prev) => [...prev, name]);
    setSelectedSubjects((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setCustomInput("");
    requestAnimationFrame(() => addInputRef.current?.focus());
  };

  const finish = async (skipped: boolean) => {
    if (finishingRef.current || !userId) return;
    finishingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const answers: OnboardingAnswers = skipped
      ? { subjects: [], level: "", goal: "", skipped: true }
      : { subjects: selectedSubjects, level, goal, skipped: false };
    const result = await saveOnboardingToAccount(userId, answers);
    if (!result.success) {
      finishingRef.current = false;
      setSaving(false);
      setSaveError(ONBOARDING_COPY.saveError);
      return;
    }
    saveOnboarding({
      completed: true,
      subjects: answers.subjects,
      level: answers.level,
      goal: answers.goal,
      skipped: answers.skipped,
    });
    router.replace("/tutor");
  };

  const goNext = () => {
    if (!valid || saving) return;
    if (stepIndex < 2) {
      setDirection(1);
      setStepIndex((value) => value + 1);
    } else {
      void finish(false);
    }
  };

  const goBack = () => {
    if (stepIndex <= 0 || saving) return;
    setDirection(-1);
    setStepIndex((value) => value - 1);
  };

  const stepCopy =
    stepIndex === 0 ? ONBOARDING_COPY.subjectsStep : stepIndex === 1 ? ONBOARDING_COPY.levelStep : ONBOARDING_COPY.goalStep;
  const radioOptions: OnboardingOption[] | null =
    stepIndex === 1 ? ONBOARDING_COPY.levelStep.options : stepIndex === 2 ? ONBOARDING_COPY.goalStep.options : null;
  const radioValue = stepIndex === 1 ? level : goal;
  const allSubjects = [...ONBOARDING_SUBJECTS, ...customSubjects];

  return (
    <main
      className="relative min-h-screen overflow-hidden bg-black text-[#f5f5f5] selection:bg-[#e83d91]/30"
      style={{ fontFamily: "'DM Sans', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif" }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 70% 50% at 50% 0%, rgba(232,61,145,0.10), transparent 70%), radial-gradient(1.5px 1.5px at 12% 22%, rgba(255,255,255,0.45), transparent), radial-gradient(1px 1px at 78% 16%, rgba(255,255,255,0.35), transparent), radial-gradient(1.5px 1.5px at 88% 64%, rgba(232,61,145,0.55), transparent), radial-gradient(1px 1px at 22% 74%, rgba(255,255,255,0.3), transparent), radial-gradient(1.5px 1.5px at 58% 30%, rgba(255,255,255,0.25), transparent), linear-gradient(#050207, #000 60%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[-62vh] left-1/2 h-[80vh] w-[150vw] -translate-x-1/2 rounded-[50%] border-t border-[#e83d91]/55"
        style={{
          background: "radial-gradient(ellipse at 50% 0%, rgba(232,61,145,0.16), transparent 62%)",
          boxShadow: "0 -8px 60px rgba(232,61,145,0.18)",
        }}
      />

      <div className="absolute left-9 top-7 z-10 flex items-center gap-2.5">
        <img src="/brand/comega-splash-icon.svg" alt="" className="h-[26px] w-auto" draggable={false} />
        <span className="text-[21px] font-semibold tracking-[-0.01em]">Comega</span>
      </div>

      <div className="cm-onb-content relative z-10 grid min-h-screen place-items-center px-6 pb-8 pt-20">
        <section
          aria-label="Set up your tutor"
          className="cm-onb-card w-full max-w-[560px] rounded-[28px] border border-[#242424] bg-[linear-gradient(180deg,rgba(18,14,20,0.82),rgba(8,8,10,0.9))] p-[34px_40px_30px] shadow-[0_30px_80px_rgba(0,0,0,0.55)] backdrop-blur-[14px]"
        >
          <div className="cm-onb-top mb-[30px] flex items-center gap-5">
            <div
              className="grid flex-1 grid-cols-3 gap-1.5"
              role="progressbar"
              aria-valuemin={1}
              aria-valuemax={3}
              aria-valuenow={stepIndex + 1}
              aria-label={ONBOARDING_COPY.progressLabel}
            >
              {[0, 1, 2].map((segment) => (
                <span key={segment} className="relative h-[3px] overflow-hidden rounded-[3px] bg-[#1d1d20]">
                  <span className={`cm-onb-seg-fill absolute inset-0 block rounded-[3px] bg-[#e83d91] ${segment <= stepIndex ? "on" : ""}`} />
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void finish(true)}
              disabled={saving}
              className="shrink-0 text-[13.5px] font-medium text-[#8a8a90] transition-colors hover:text-white disabled:opacity-60 motion-reduce:transition-none"
            >
              {ONBOARDING_COPY.skip}
            </button>
          </div>

          <div
            key={stepIndex}
            className="cm-onb-step"
            style={{ "--dx": direction < 0 ? "-14px" : "14px" } as CSSProperties}
          >
            <h1 ref={headingRef} tabIndex={-1} className="text-[clamp(28px,4vw,36px)] font-semibold leading-[1.12] tracking-[-0.025em] outline-none">
              {stepCopy.title}
            </h1>
            <p className="mt-2.5 text-[15.5px] leading-relaxed text-[#8a8a90]">{stepCopy.lede}</p>

            {stepIndex === 0 ? (
              <>
                <div className="cm-onb-chips mt-6 flex flex-wrap gap-2">
                  {allSubjects.map((name) => {
                    const checked = selectedSubjects.includes(name);
                    return (
                      <label
                        key={name}
                        className={`relative inline-flex h-[42px] cursor-pointer items-center rounded-full border px-[18px] text-[15px] font-medium transition-colors focus-within:ring-2 focus-within:ring-[#e83d91] motion-reduce:transition-none ${
                          checked
                            ? "border-[#e83d91]/55 bg-[linear-gradient(180deg,rgba(232,61,145,0.09),#0a0a0a)]"
                            : "border-[#242424] bg-[#0a0a0a] hover:border-[#34343a]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          value={name}
                          checked={checked}
                          onChange={(event) => toggleSubject(name, event.target.checked)}
                          className="sr-only"
                        />
                        <span>{name}</span>
                      </label>
                    );
                  })}
                </div>
                <input
                  ref={addInputRef}
                  value={customInput}
                  onChange={(event) => setCustomInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addCustomSubject();
                    }
                  }}
                  maxLength={30}
                  placeholder={ONBOARDING_COPY.subjectsStep.customPlaceholder}
                  aria-label={ONBOARDING_COPY.subjectsStep.customLabel}
                  autoComplete="off"
                  className="mt-3.5 h-[50px] w-full rounded-[14px] border border-[#242424] bg-transparent px-[18px] text-[15px] text-[#f5f5f5] outline-none transition-colors placeholder:text-[#5f5f66] focus:border-[#e83d91]/55 focus:ring-2 focus:ring-[#e83d91] motion-reduce:transition-none"
                />
              </>
            ) : (
              <div className="cm-onb-opts mt-6 grid gap-2" role="radiogroup" aria-label={stepCopy.title}>
                {radioOptions?.map((option) => {
                  const checked = radioValue === option.value;
                  return (
                    <label
                      key={option.value}
                      className={`relative block cursor-pointer rounded-[18px] border transition-colors focus-within:ring-2 focus-within:ring-[#e83d91] motion-reduce:transition-none ${
                        checked
                          ? "border-[#e83d91]/55 bg-[linear-gradient(180deg,rgba(232,61,145,0.07),#0a0a0a)]"
                          : "border-[#242424] bg-[#0a0a0a] hover:border-[#34343a]"
                      }`}
                    >
                      <input
                        type="radio"
                        name={stepIndex === 1 ? "level" : "goal"}
                        value={option.value}
                        checked={checked}
                        onChange={() => (stepIndex === 1 ? setLevel(option.value) : setGoal(option.value))}
                        className="sr-only"
                      />
                      <span className="cm-onb-opt-in grid grid-cols-[1fr_24px] items-center gap-3.5 px-[18px] py-3.5">
                        <span>
                          <span className="block text-[15.5px] font-semibold tracking-[-0.005em]">{option.label}</span>
                          <span className="mt-0.5 block text-[14px] text-[#8a8a90]">{option.description}</span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={`grid h-6 w-6 place-items-center rounded-full border-[1.5px] transition-colors motion-reduce:transition-none ${
                            checked ? "border-[#e83d91] bg-[#e83d91]" : "border-[#3a3a3e]"
                          }`}
                        >
                          <Tick checked={checked} />
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="cm-onb-foot mt-6 grid gap-2.5" style={{ gridTemplateColumns: stepIndex === 0 ? "1fr" : "auto 1fr" }}>
            {stepIndex > 0 ? (
              <button
                type="button"
                onClick={goBack}
                disabled={saving}
                className="h-[52px] rounded-[14px] border border-[#242424] bg-transparent px-[22px] text-[15.5px] font-semibold text-[#f5f5f5] transition-colors hover:border-[#3a3a3e] disabled:opacity-60 motion-reduce:transition-none"
              >
                {ONBOARDING_COPY.back}
              </button>
            ) : null}
            <button
              type="button"
              onClick={goNext}
              disabled={!valid || saving}
              className="h-[52px] rounded-[14px] bg-[#f5f5f5] text-[15.5px] font-semibold text-[#0a0a0a] transition enabled:hover:bg-white enabled:active:scale-[0.985] disabled:cursor-not-allowed disabled:bg-[#1a1a1c] disabled:text-[#5c5c62] motion-reduce:transition-none motion-reduce:enabled:active:scale-100"
            >
              {saving && stepIndex === 2
                ? ONBOARDING_COPY.saving
                : stepIndex === 2
                  ? ONBOARDING_COPY.startLearning
                  : ONBOARDING_COPY.continue}
            </button>
          </div>
          {saveError ? (
            <p role="alert" className="mt-3 text-center text-[13.5px] text-[#f3a3c0]">
              {saveError}
            </p>
          ) : null}
        </section>
      </div>
    </main>
  );
}
