"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { getDesktopPostAuthRoute, markGuestSkip } from "@/lib/settings";
import { DesktopLogin } from "@/components/login/desktop-login";
import { GoogleIcon } from "@/components/login/google-icon";
import { Eye, EyeOff, ArrowLeft, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";

/** Signed-in flow (desktop + browser): login -> terms -> onboarding -> tutor. */
function routeAfterAuth(userId: string, metadata?: Record<string, unknown> | null, createdAt?: string | null): string {
  return getDesktopPostAuthRoute(userId, metadata, createdAt);
}

/** Turn raw Supabase/GoTrue errors into instructions the student can act on. */
function friendlyAuthError(raw: string): string {
  if (/email rate limit|over_email_send_rate_limit/i.test(raw)) {
    return "Supabase's email quota is full right now. Wait about an hour, or ask the admin to turn off email confirmation in Supabase → Authentication → Providers → Email for local testing.";
  }
  if (/email not confirmed|not confirmed|confirm your email/i.test(raw)) {
    return "Please confirm your email with the link we sent, then sign in. You can also resend it below.";
  }
  if (/provider is not enabled|unsupported provider/i.test(raw)) {
    return "Google sign-in is not enabled in this Supabase project yet. Enable it in Supabase → Authentication → Providers → Google.";
  }
  return raw;
}

export default function LoginPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [view, setView] = useState<"welcome" | "email">("welcome");
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  // Desktop planet speed-up: increments on each email keystroke (desktop card only).
  const [emailBoostSignal, setEmailBoostSignal] = useState(0);
  const handleDesktopEmailChange = (value: string) => {
    setEmail(value);
    setEmailBoostSignal((s) => s + 1);
  };

  // If already authenticated, redirect to onboarding or tutor based on completion
  useEffect(() => {
    if (!authLoading && user) {
      router.replace(routeAfterAuth(user.id, user.user_metadata, user.created_at));
    }
  }, [user, authLoading, router]);

  // Google OAuth Handler
  const handleGoogleSignIn = async () => {
    setErrorAndSuccess(null, null);
    if (!isSupabaseConfigured()) {
      setErrorMessage(
        "Supabase credentials are not configured yet. Please add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to your .env.local file."
      );
      return;
    }

    try {
      setIsGoogleLoading(true);
      const isDesktop =
        typeof window !== "undefined" && window.comegaDesktop?.isDesktop === true;
      const redirectUrl = isDesktop
        ? "comega-desktop://auth/callback"
        : `${window.location.origin}/auth/callback`;

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            access_type: "offline",
            prompt: "consent",
          },
          // Desktop: hand the authorize URL to the default browser instead of
          // navigating the app window to Google (which the shell blocks).
          skipBrowserRedirect: isDesktop,
        },
      });

      if (error) {
        throw error;
      }

      if (isDesktop) {
        const opened = !!data?.url && !!window.comegaDesktop?.openExternal?.(data.url);
        if (!opened) {
          throw new Error("Could not open your browser for Google sign-in. Please try again.");
        }
        // Stay in loading state: the browser returns via the deep link, which
        // reloads the app on /auth/callback.
        return;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Google sign in failed";
      setErrorMessage(friendlyAuthError(msg));
      setIsGoogleLoading(false);
    }
  };

  // Email/Password Login or Signup Handler
  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorAndSuccess(null, null);

    if (!email.trim() || !password) {
      setErrorMessage("Please enter both email and password.");
      return;
    }

    if (password.length < 6) {
      setErrorMessage("Password must be at least 6 characters.");
      return;
    }

    if (!isSupabaseConfigured()) {
      setErrorMessage(
        "Supabase credentials are not configured yet. Please add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to your .env.local file."
      );
      return;
    }

    try {
      setIsSubmitting(true);

      if (authMode === "login") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) throw error;

        if (data?.session) {
          router.replace(
            routeAfterAuth(
              data.user?.id ?? data.session.user.id,
              data.user?.user_metadata ?? data.session.user.user_metadata,
              data.user?.created_at ?? data.session.user.created_at
            )
          );
        }
      } else {
        // Sign Up
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim() || undefined,
            },
          },
        });

        if (error) throw error;

        if (data.session) {
          router.replace(
            routeAfterAuth(
              data.user?.id ?? data.session.user.id,
              data.user?.user_metadata ?? data.session.user.user_metadata,
              data.user?.created_at ?? data.session.user.created_at
            )
          );
        } else {
          setSuccessMessage(
            "Account created! Please check your email inbox to verify your account before logging in."
          );
          setAuthMode("login");
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Authentication failed";
      setErrorMessage(friendlyAuthError(msg));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Forgot Password Handler
  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setErrorMessage("Please enter your email above to receive a password reset link.");
      return;
    }

    if (!isSupabaseConfigured()) {
      setErrorMessage("Supabase is not configured yet in .env.local.");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorAndSuccess(null, null);
      const redirectUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}/auth/callback?next=/reset-password`
          : undefined;

      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: redirectUrl,
      });

      if (error) throw error;
      setSuccessMessage("Password reset instructions have been sent to your email.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to send reset link";
      setErrorMessage(friendlyAuthError(msg));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!email.trim()) {
      setErrorMessage("Enter your email address first.");
      return;
    }
    setResending(true);
    setErrorAndSuccess(null, null);
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email: email.trim() });
      if (error) throw error;
      setSuccessMessage("Confirmation email sent again. Check your inbox.");
    } catch (err) {
      setErrorMessage(friendlyAuthError(err instanceof Error ? err.message : "Could not resend email"));
    } finally {
      setResending(false);
    }
  };

  const setErrorAndSuccess = (err: string | null, succ: string | null) => {
    setErrorMessage(err);
    setSuccessMessage(succ);
  };

  // Skip: signed-in users follow the normal flow; guests enter the tutor
  // directly for this session instead of looping through the onboarding intro.
  const handleSkip = () => {
    if (user) {
      router.push(routeAfterAuth(user.id, user.user_metadata, user.created_at));
      return;
    }
    markGuestSkip();
    router.push("/tutor");
  };

  return (
    <>
    <div className="relative min-h-screen bg-[#07060B] text-white flex flex-col justify-between selection:bg-[#8B5CF6]/30 overflow-x-hidden lg:hidden">
      {/* Ambient lighting & radial glows matching reference */}
      <div
        className="pointer-events-none absolute top-0 right-0 w-[340px] h-[340px] rounded-full bg-[#7C3AED]/25 blur-[90px] -z-0"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute top-28 left-0 w-[240px] h-[240px] rounded-full bg-[#C026D3]/15 blur-[80px] -z-0"
        aria-hidden="true"
      />

      {/* Main Responsive Mobile-First Frame */}
      <div className="relative z-10 w-full max-w-[430px] mx-auto min-h-[100dvh] flex flex-col justify-between overflow-x-hidden">
        {/* Top 3D Spline / Ribbon Section — Fully fitted to screen width */}
        <div
          className={`w-full relative flex items-center justify-center overflow-visible transition-all duration-500 ease-out select-none pointer-events-none ${
            view === "welcome"
              ? "h-[50vh] min-h-[360px] max-h-[460px] pt-1"
              : "h-[180px] min-h-[160px] max-h-[200px] pt-2"
          }`}
        >
          <div className="relative w-full h-full flex items-center justify-center">
            <Image
              src="/brand/auth-ribbon.png"
              alt="Comega 3D Fluid Ribbon"
              width={420}
              height={480}
              priority
              className={`w-full h-full object-contain transition-all duration-500 ease-out drop-shadow-[0_16px_48px_rgba(236,72,153,0.28)] ${
                view === "welcome"
                  ? "scale-[1.32] translate-x-[3%] -translate-y-[2%]"
                  : "scale-[0.88] -translate-y-2"
              }`}
            />
          </div>
        </div>

        {/* Content Section: Welcome / Email Form */}
        <div className="w-full flex-1 flex flex-col justify-between px-6 pb-6 pt-0">
          {view === "welcome" ? (
            /* VIEW 1: WELCOME SCREEN (Matches provided reference screenshot) */
            <div className="flex-1 flex flex-col justify-center text-center space-y-6 my-auto">
              {/* Typography */}
              <div className="space-y-2">
                <h1 className="text-3xl sm:text-[36px] font-semibold tracking-[-0.03em] leading-tight text-white">
                  Welcome
                </h1>
                <p className="text-[14px] sm:text-[15px] text-gray-400 font-normal max-w-[300px] mx-auto leading-relaxed">
                  Your AI-Powered Academic Journey Starts here
                </p>
              </div>

              {/* Status / Error Alert */}
              {errorMessage && (
                <div className="w-full flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-[13px] text-left">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="w-full space-y-3 pt-1">
                {/* Continue with Google */}
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isGoogleLoading}
                  className="w-full flex items-center justify-center gap-3 py-3.5 px-6 rounded-full bg-[#151421]/90 hover:bg-[#1D1C2E] border border-white/12 hover:border-white/20 text-[14px] sm:text-[15px] font-medium text-white transition-all duration-200 active:scale-[0.99] disabled:opacity-50 shadow-md backdrop-blur-sm"
                >
                  {isGoogleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
                  ) : (
                    <GoogleIcon className="w-4 h-4" />
                  )}
                  <span>Continue with Google</span>
                </button>

                {/* Continue with Email */}
                <button
                  type="button"
                  onClick={() => {
                    setErrorAndSuccess(null, null);
                    setView("email");
                  }}
                  className="w-full flex items-center justify-center py-3.5 px-6 rounded-full bg-[#151421]/90 hover:bg-[#1D1C2E] border border-white/12 hover:border-white/20 text-[14px] sm:text-[15px] font-medium text-white transition-all duration-200 active:scale-[0.99] shadow-md backdrop-blur-sm"
                >
                  Continue with Email
                </button>
              </div>

              {/* Skip Option */}
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={handleSkip}
                  className="text-[13px] sm:text-[14px] text-gray-400 hover:text-white transition-colors cursor-pointer py-1"
                >
                  Skip
                </button>
              </div>
            </div>
          ) : (
            /* VIEW 2: EMAIL LOGIN & SIGNUP FORM */
            <div className="w-full flex flex-col space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300">
              {/* Back to Welcome */}
              <button
                type="button"
                onClick={() => {
                  setErrorAndSuccess(null, null);
                  setView("welcome");
                }}
                className="self-start flex items-center gap-1.5 text-[13px] text-gray-400 hover:text-white transition-colors -ml-1 py-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>

              {/* Form Title & Mode Switcher */}
              <div className="space-y-1">
                <h2 className="text-[26px] sm:text-[28px] font-semibold text-white tracking-[-0.02em] leading-tight">
                  {authMode === "login" ? "Welcome back" : "Create an account"}
                </h2>
                <p className="text-[13px] sm:text-[14px] text-gray-400 leading-relaxed font-normal">
                  {authMode === "login"
                    ? "Sign in with your email and password"
                    : "Join Comega to power your academic study"}
                </p>
              </div>

              {/* Feedback Alerts */}
              {errorMessage && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-[13px]">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[13px]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                  <span>{successMessage}</span>
                </div>
              )}

              {(/(confirm|verification)/i.test(errorMessage || "") || /confirm|verify/i.test(successMessage || "")) && email.trim() && (
                <button
                  type="button"
                  onClick={handleResendConfirmation}
                  disabled={resending}
                  className="self-start text-[13px] font-medium text-[#8DBBFF] hover:text-white disabled:opacity-50 transition-colors"
                >
                  {resending ? "Sending…" : "Resend confirmation email"}
                </button>
              )}

              <form onSubmit={handleEmailAuth} className="space-y-3.5">
                {/* Full Name for Signup */}
                {authMode === "signup" && (
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium text-gray-300">Full Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Alex Kaushal"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#14131D] border border-white/10 text-white placeholder-gray-500 text-[14px] sm:text-[15px] focus:outline-none focus:border-purple-500/60 focus:ring-1 focus:ring-purple-500/50 transition-all"
                    />
                  </div>
                )}

                {/* Email Address */}
                <div className="space-y-1.5">
                  <label className="text-[13px] font-medium text-gray-300">Email Address</label>
                  <input
                    type="email"
                    required
                    placeholder="student@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-[#14131D] border border-white/10 text-white placeholder-gray-500 text-[14px] sm:text-[15px] focus:outline-none focus:border-purple-500/60 focus:ring-1 focus:ring-purple-500/50 transition-all"
                  />
                </div>

                {/* Password with Eye Toggle */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[13px] font-medium text-gray-300">Password</label>
                    {authMode === "login" && (
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        className="text-[13px] text-purple-400 hover:text-purple-300 transition-colors"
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
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-4 py-3 pr-11 rounded-xl bg-[#14131D] border border-white/10 text-white placeholder-gray-500 text-[14px] sm:text-[15px] focus:outline-none focus:border-purple-500/60 focus:ring-1 focus:ring-purple-500/50 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-200 transition-colors"
                      tabIndex={-1}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full mt-2 py-3.5 px-6 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:from-[#6D28D9] hover:to-[#7E22CE] text-white text-[14px] sm:text-[15px] font-semibold transition-all duration-200 active:scale-[0.99] disabled:opacity-50 flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(139,92,246,0.35)]"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{authMode === "login" ? "Signing In..." : "Creating Account..."}</span>
                    </>
                  ) : (
                    <span>{authMode === "login" ? "Sign In" : "Create Account"}</span>
                  )}
                </button>
              </form>

              {/* Toggle Mode: Login vs Signup */}
              <div className="text-center pt-2">
                <p className="text-[13px] text-gray-400">
                  {authMode === "login" ? "Don't have an account yet?" : "Already have an account?"}{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorAndSuccess(null, null);
                      setAuthMode(authMode === "login" ? "signup" : "login");
                    }}
                    className="text-purple-400 hover:text-purple-300 font-medium transition-colors ml-1"
                  >
                    {authMode === "login" ? "Sign Up" : "Log In"}
                  </button>
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Footer: Privacy Policy & Terms & Condition */}
        <div className="w-full flex items-center justify-between pt-6 text-[12px] sm:text-[13px] text-gray-500 font-normal">
          <Link
            href="/privacy"
            onClick={(e) => e.preventDefault()}
            className="hover:text-gray-400 transition-colors"
          >
            Privacy Policy
          </Link>
          <Link
            href="/terms"
            onClick={(e) => e.preventDefault()}
            className="hover:text-gray-400 transition-colors"
          >
            Terms &amp; Condition
          </Link>
        </div>
      </div>
    </div>

    <DesktopLogin
      boostSignal={emailBoostSignal}
      view={view}
      authMode={authMode}
      email={email}
      password={password}
      fullName={fullName}
      showPassword={showPassword}
      isSubmitting={isSubmitting}
      isGoogleLoading={isGoogleLoading}
      errorMessage={errorMessage}
      successMessage={successMessage}
      resending={resending}
      onEmailChange={handleDesktopEmailChange}
      onPasswordChange={setPassword}
      onFullNameChange={setFullName}
      onTogglePassword={() => setShowPassword((value) => !value)}
      onToggleAuthMode={() => {
        setErrorAndSuccess(null, null);
        setAuthMode(authMode === "login" ? "signup" : "login");
      }}
      onBackToWelcome={() => {
        setErrorAndSuccess(null, null);
        setView("welcome");
      }}
      onGoToEmailView={() => {
        setErrorAndSuccess(null, null);
        setView("email");
      }}
      onGoogleSignIn={() => void handleGoogleSignIn()}
      onEmailAuth={handleEmailAuth}
      onForgotPassword={() => void handleForgotPassword()}
      onResendConfirmation={() => void handleResendConfirmation()}
      onSkip={handleSkip}
    />
    </>
  );
}

