"use client";

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { LEGAL_URLS, TERMS_SCREEN_COPY, TERMS_VERSION } from "@/lib/legal";
import {
  ONBOARDING_SETUP_PATH,
  getStoredOnboarding,
  getStoredTermsAcceptance,
  getTermsAcceptanceFromMetadata,
  isLegacyAccount,
  saveTermsAcceptance,
  saveTermsAcceptanceToAccount,
} from "@/lib/settings";
import "./terms-accept.css";

declare global {
  interface Window {
    comegaDesktop?: {
      isDesktop?: boolean;
      openExternal?: (url: string) => boolean;
    };
  }
}

interface CheckRowProps {
  id: string;
  title: string;
  description: string;
  optional?: boolean;
  checked: boolean;
  readUrl?: string;
  onRead?: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onChange: (checked: boolean) => void;
}

function CheckRow({ id, title, description, optional, checked, readUrl, onRead, onChange }: CheckRowProps) {
  return (
    <div
      className={`grid grid-cols-[1fr_auto] items-center rounded-[18px] border transition-colors focus-within:ring-2 focus-within:ring-[#e83d91] motion-reduce:transition-none ${
        checked
          ? "border-[#e83d91]/55 bg-[linear-gradient(180deg,rgba(232,61,145,0.07),#0a0a0a)]"
          : "border-[#242424] bg-[#0a0a0a]"
      }`}
    >
      <label
        htmlFor={id}
        className="cm-terms-row-label grid cursor-pointer grid-cols-[24px_1fr] items-start gap-4 px-[18px] py-4"
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="sr-only"
        />
        <span
          aria-hidden="true"
          className={`mt-0.5 grid h-6 w-6 place-items-center rounded-lg border-[1.5px] transition-colors motion-reduce:transition-none ${
            checked ? "border-[#e83d91] bg-[#e83d91]" : "border-[#3a3a3e] bg-transparent"
          }`}
        >
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5 fill-none stroke-white transition-all duration-300 motion-reduce:transition-none"
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ strokeDasharray: 20, strokeDashoffset: checked ? 0 : 20 }}
            aria-hidden="true"
          >
            <path d="M3.5 8.5l3 3 6-7" />
          </svg>
        </span>
        <span>
          <span className="text-[15.5px] font-semibold tracking-[-0.005em]">
            {title}
            {optional ? <em className="ml-1.5 text-[13.5px] font-normal not-italic text-[#8a8a90]">Optional</em> : null}
          </span>
          <span className="mt-[3px] block text-[14px] leading-snug text-[#8a8a90]">{description}</span>
        </span>
      </label>
      {readUrl ? (
        <a
          href={readUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onRead}
          className="mr-[18px] border-b border-transparent pb-0.5 text-[13.5px] font-medium text-[#8a8a90] transition-colors hover:border-[#e83d91] hover:text-[#f5f5f5] motion-reduce:transition-none"
        >
          {TERMS_SCREEN_COPY.read}
        </a>
      ) : null}
    </div>
  );
}

export default function TermsAcceptPage() {
  const router = useRouter();
  const { user, loading, signOut } = useAuth();
  const [termsChecked, setTermsChecked] = useState(false);
  const [privacyChecked, setPrivacyChecked] = useState(false);
  const [updatesChecked, setUpdatesChecked] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const syncAttempted = useRef(false);

  const userId = user?.id ?? null;
  const canAgree = termsChecked && privacyChecked;
  const allChecked = termsChecked && privacyChecked && updatesChecked;

  useEffect(() => {
    if (loading || !user || !userId) return;
    // Existing accounts from before the rollout skip both gates.
    if (isLegacyAccount(user.created_at)) {
      router.replace("/tutor");
      return;
    }
    const nextPath = getStoredOnboarding().completed ? "/tutor" : ONBOARDING_SETUP_PATH;
    const remote = getTermsAcceptanceFromMetadata(user.user_metadata);
    if (remote?.version === TERMS_VERSION) {
      router.replace(nextPath);
      return;
    }
    // Legacy same-device acceptance: migrate it to the account, then continue.
    const local = getStoredTermsAcceptance();
    if (local?.version === TERMS_VERSION && local.userId === userId && !syncAttempted.current) {
      syncAttempted.current = true;
      void saveTermsAcceptanceToAccount(userId, local.marketingOptIn, local.acceptedAt).finally(() => {
        router.replace(nextPath);
      });
    }
  }, [loading, user, userId, router]);

  if (loading) {
    return <div className="min-h-screen bg-black" aria-label="Checking Comega session" />;
  }

  if (!user) {
    return (
      <main className="grid min-h-screen place-items-center bg-black px-6 text-[#f5f5f5]">
        <div className="text-center">
          <p className="text-[15px] text-[#8a8a90]">Sign in to review the terms.</p>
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

  const handleRead = (url: string) => (event: ReactMouseEvent<HTMLAnchorElement>) => {
    // In Electron, hand the legal page to the default browser via IPC.
    // In a regular browser the anchor's target=_blank already does this.
    if (window.comegaDesktop?.openExternal?.(url)) {
      event.preventDefault();
    }
  };

  const handleAgree = async () => {
    if (!canAgree || !userId || saving) return;
    setSaving(true);
    setSaveError(null);
    const result = await saveTermsAcceptanceToAccount(userId, updatesChecked);
    if (!result.success) {
      setSaving(false);
      setSaveError(TERMS_SCREEN_COPY.saveError);
      return;
    }
    saveTermsAcceptance(userId, updatesChecked, result.acceptedAt);
    router.replace(getStoredOnboarding().completed ? "/tutor" : ONBOARDING_SETUP_PATH);
  };

  const handleDecline = async () => {
    if (declining) return;
    setDeclining(true);
    try {
      await signOut();
    } finally {
      router.replace("/login");
    }
  };

  const toggleAll = () => {
    const next = !allChecked;
    setTermsChecked(next);
    setPrivacyChecked(next);
    setUpdatesChecked(next);
  };

  return (
    <main
      className="cm-terms-page relative min-h-screen overflow-hidden bg-black text-[#f5f5f5] selection:bg-[#e83d91]/30"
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

      <div className="cm-terms-content relative z-10 grid min-h-screen place-items-center px-6 pb-8 pt-20">
        <section
          aria-labelledby="terms-title"
          className="cm-terms-card w-full max-w-[560px] rounded-[28px] border border-[#242424] bg-[linear-gradient(180deg,rgba(18,14,20,0.82),rgba(8,8,10,0.9))] p-8 shadow-[0_30px_80px_rgba(0,0,0,0.55)] backdrop-blur-[14px] sm:p-10 sm:pb-[30px]"
        >
          <h1 id="terms-title" className="cm-terms-heading text-[clamp(30px,4.4vw,38px)] font-semibold leading-[1.1] tracking-[-0.025em]">
            {TERMS_SCREEN_COPY.heading}
          </h1>
          <div className="mt-2.5 flex items-baseline justify-between gap-4">
            <p className="text-[15.5px] leading-relaxed text-[#8a8a90]">{TERMS_SCREEN_COPY.lede}</p>
            <button
              type="button"
              onClick={toggleAll}
              className="shrink-0 text-[13.5px] font-medium text-[#8a8a90] transition-colors hover:text-white motion-reduce:transition-none"
            >
              {allChecked ? TERMS_SCREEN_COPY.clearAll : TERMS_SCREEN_COPY.selectAll}
            </button>
          </div>

          <div className="cm-terms-list my-[22px] grid gap-2.5">
            <CheckRow
              id="terms-accept"
              title={TERMS_SCREEN_COPY.rows.terms.title}
              description={TERMS_SCREEN_COPY.rows.terms.description}
              checked={termsChecked}
              readUrl={LEGAL_URLS.terms}
              onRead={handleRead(LEGAL_URLS.terms)}
              onChange={setTermsChecked}
            />
            <CheckRow
              id="privacy-accept"
              title={TERMS_SCREEN_COPY.rows.privacy.title}
              description={TERMS_SCREEN_COPY.rows.privacy.description}
              checked={privacyChecked}
              readUrl={LEGAL_URLS.privacy}
              onRead={handleRead(LEGAL_URLS.privacy)}
              onChange={setPrivacyChecked}
            />
            <CheckRow
              id="updates-accept"
              title={TERMS_SCREEN_COPY.rows.updates.title}
              description={TERMS_SCREEN_COPY.rows.updates.description}
              optional
              checked={updatesChecked}
              onChange={setUpdatesChecked}
            />
          </div>

          <button
            type="button"
            onClick={handleAgree}
            disabled={!canAgree || saving}
            className="cm-terms-agree h-[52px] w-full rounded-[14px] bg-[#f5f5f5] text-[15.5px] font-semibold text-[#0a0a0a] transition enabled:hover:bg-white enabled:active:scale-[0.985] disabled:cursor-not-allowed disabled:bg-[#1a1a1c] disabled:text-[#5c5c62] motion-reduce:transition-none motion-reduce:enabled:active:scale-100"
          >
            {saving ? TERMS_SCREEN_COPY.saving : TERMS_SCREEN_COPY.agree}
          </button>
          {saveError ? (
            <p role="alert" className="mt-3 text-center text-[13.5px] text-[#f3a3c0]">
              {saveError}
            </p>
          ) : null}
          <button
            type="button"
            onClick={handleDecline}
            disabled={declining}
            className="cm-terms-decline mt-1.5 h-[42px] w-full text-[14.5px] font-medium text-[#8a8a90] transition-colors hover:text-white disabled:opacity-60 motion-reduce:transition-none"
          >
            {TERMS_SCREEN_COPY.decline}
          </button>
        </section>
      </div>
    </main>
  );
}
