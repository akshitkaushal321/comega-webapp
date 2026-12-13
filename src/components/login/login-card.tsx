"use client";

import type { FormEvent } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { GoogleIcon } from "./google-icon";

export interface LoginCardProps {
  view: "welcome" | "email";
  authMode: "login" | "signup";
  email: string;
  password: string;
  fullName: string;
  showPassword: boolean;
  isSubmitting: boolean;
  isGoogleLoading: boolean;
  errorMessage: string | null;
  successMessage: string | null;
  resending: boolean;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onFullNameChange: (value: string) => void;
  onTogglePassword: () => void;
  onToggleAuthMode: () => void;
  onBackToWelcome: () => void;
  onGoToEmailView: () => void;
  onGoogleSignIn: () => void;
  onEmailAuth: (e: FormEvent) => void;
  onForgotPassword: () => void;
  onResendConfirmation: () => void;
  onSkip: () => void;
}

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-[#ff6fae] focus-visible:outline-offset-2";
const INPUT =
  "h-[54px] w-full rounded-full border border-white/[0.14] bg-[#151218] pl-[22px] pr-[22px] text-[15px] font-medium text-white placeholder:text-[#9b939f] transition-colors focus-visible:outline-2 focus-visible:outline-[#ff6fae] focus-visible:outline-offset-2";
const LABEL = "text-[13px] font-medium text-[#d9d3e3]";

/**
 * Desktop glass login card (reference/comega-login-new.html). Presentational
 * only: every action delegates to the existing handlers in the login page.
 */
export function LoginCard(props: LoginCardProps) {
  const {
    view,
    authMode,
    email,
    password,
    fullName,
    showPassword,
    isSubmitting,
    isGoogleLoading,
    errorMessage,
    successMessage,
    resending,
    onEmailChange,
    onPasswordChange,
    onFullNameChange,
    onTogglePassword,
    onToggleAuthMode,
    onBackToWelcome,
    onGoToEmailView,
    onGoogleSignIn,
    onEmailAuth,
    onForgotPassword,
    onResendConfirmation,
    onSkip,
  } = props;

  return (
    <div className="flex w-[440px] flex-col gap-[14px] rounded-[28px] border border-white/[0.09] bg-[#121015]/[0.72] p-12 px-10 shadow-[0_40px_100px_rgba(0,0,0,0.6)] backdrop-blur-[22px]">
      {view === "welcome" ? (
        <form
          className="flex flex-col gap-[14px]"
          onSubmit={(e) => {
            e.preventDefault();
            onGoToEmailView();
          }}
        >
          <h2 className="text-[34px] font-bold leading-tight tracking-[-0.02em] text-white">
            Welcome back
          </h2>
          <p className="mb-2 text-[15px] text-[#9b939f]">
            Your AI-powered academic journey starts here.
          </p>

          {errorMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-left text-[13px] text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="relative">
            <input
              type="email"
              placeholder="Enter your email"
              aria-label="Email"
              value={email}
              onChange={(e) => onEmailChange(e.target.value)}
              className={`${INPUT} pr-[60px]`}
            />
            <button
              type="submit"
              aria-label="Continue"
              className={`absolute right-[9px] top-[9px] grid h-9 w-9 place-items-center rounded-full bg-[#ff2d87] text-white transition-transform duration-150 hover:scale-105 active:scale-95 ${FOCUS}`}
            >
              <ArrowRight className="h-[18px] w-[18px]" strokeWidth={2} />
            </button>
          </div>

          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={isGoogleLoading}
            className={`flex h-[54px] items-center justify-center gap-2.5 rounded-xl bg-[#f4f1f5] text-[15px] font-medium text-[#17131b] transition-all duration-150 hover:-translate-y-px active:scale-[0.99] disabled:opacity-50 ${FOCUS}`}
          >
            {isGoogleLoading ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin" />
            ) : (
              <GoogleIcon className="h-[19px] w-[19px]" />
            )}
            <span>Continue with Google</span>
          </button>

          <button
            type="button"
            onClick={onGoToEmailView}
            className={`flex h-[54px] items-center justify-center rounded-xl border border-white/[0.14] bg-[#151218] text-[15px] font-medium text-white transition-all duration-150 hover:-translate-y-px active:scale-[0.99] ${FOCUS}`}
          >
            Continue with Email
          </button>

          <button
            type="button"
            onClick={onSkip}
            className={`py-2.5 text-center text-[14px] text-[#9b939f] transition-colors hover:text-white ${FOCUS} rounded-lg`}
          >
            Skip for now
          </button>
        </form>
      ) : (
        <div className="flex flex-col gap-[14px]">
          <button
            type="button"
            onClick={onBackToWelcome}
            className={`-ml-1 flex items-center gap-1.5 self-start rounded-lg py-1 text-[13px] text-[#9b939f] transition-colors hover:text-white ${FOCUS}`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          <div>
            <h2 className="text-[34px] font-bold leading-tight tracking-[-0.02em] text-white">
              {authMode === "login" ? "Welcome back" : "Create an account"}
            </h2>
            <p className="mt-1.5 text-[15px] text-[#9b939f]">
              {authMode === "login"
                ? "Sign in with your email and password"
                : "Join Comega to power your academic study"}
            </p>
          </div>

          {errorMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-[13px] text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-[13px] text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{successMessage}</span>
            </div>
          )}

          {(/(confirm|verification)/i.test(errorMessage || "") ||
            /confirm|verify/i.test(successMessage || "")) &&
            email.trim() && (
              <button
                type="button"
                onClick={onResendConfirmation}
                disabled={resending}
                className={`self-start rounded-lg text-[13px] font-medium text-[#8DBBFF] transition-colors hover:text-white disabled:opacity-50 ${FOCUS}`}
              >
                {resending ? "Sending…" : "Resend confirmation email"}
              </button>
            )}

          <form onSubmit={onEmailAuth} className="flex flex-col gap-[14px]">
            {authMode === "signup" && (
              <div className="space-y-1.5">
                <label className={LABEL}>Full Name</label>
                <input
                  type="text"
                  placeholder="e.g. Alex Kaushal"
                  value={fullName}
                  onChange={(e) => onFullNameChange(e.target.value)}
                  className={INPUT}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className={LABEL}>Email Address</label>
              <input
                type="email"
                required
                placeholder="student@example.com"
                value={email}
                onChange={(e) => onEmailChange(e.target.value)}
                className={INPUT}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className={LABEL}>Password</label>
                {authMode === "login" && (
                  <button
                    type="button"
                    onClick={onForgotPassword}
                    className={`rounded-lg text-[13px] text-[#ff6fae] transition-colors hover:text-white ${FOCUS}`}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => onPasswordChange(e.target.value)}
                  className={`${INPUT} pr-[52px]`}
                />
                <button
                  type="button"
                  onClick={onTogglePassword}
                  tabIndex={-1}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className={`absolute right-[9px] top-[9px] grid h-9 w-9 place-items-center rounded-full text-[#9b939f] transition-colors hover:text-white ${FOCUS}`}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className={`mt-1 flex h-[54px] items-center justify-center gap-2 rounded-full bg-[#ff2d87] text-[15px] font-semibold text-white transition-all duration-150 hover:-translate-y-px active:scale-[0.99] disabled:opacity-50 ${FOCUS}`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{authMode === "login" ? "Signing In..." : "Creating Account..."}</span>
                </>
              ) : (
                <span>{authMode === "login" ? "Sign In" : "Create Account"}</span>
              )}
            </button>
          </form>

          <p className="pt-1 text-center text-[13px] text-[#9b939f]">
            {authMode === "login" ? "Don't have an account yet?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={onToggleAuthMode}
              className={`rounded-lg font-medium text-[#ff6fae] transition-colors hover:text-white ${FOCUS}`}
            >
              {authMode === "login" ? "Sign Up" : "Log In"}
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
