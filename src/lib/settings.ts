"use client";

import { useState, useEffect, useCallback } from "react";
import { supabase, getRemoteUserId, isSupabaseConfigured } from "@/lib/supabase";
import { TERMS_ROLLOUT_AT, TERMS_VERSION } from "@/lib/legal";

/**
 * Persist the server-authoritative consent flag (and goals, when known) into
 * the existing SISM memory preferences row. Fire-and-forget: local settings
 * remain the UI source of truth, and failures only warn — the tutor route
 * still honours the per-request client flag when no server row exists yet.
 */
function syncMemoryPreferences(extra: Record<string, string | boolean> = {}): void {
  try {
    const userId = getRemoteUserId();
    if (!userId) return;
    const prefs = getStoredPreferences();
    void supabase
      .from("sism_memory_preferences")
      .upsert(
        {
          user_id: userId,
          preferences: { allowDataPersonalization: prefs.allowDataPersonalization, ...extra },
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .then(({ error }) => {
        if (error) console.warn("Could not sync memory preferences:", error.message);
      });
  } catch {
    /* remote sync unavailable — local preference still applies */
  }
}

export interface UserPreferences {
  // 1. Appearance
  theme: "dark" | "light" | "system";
  accentColor: "neutral" | "blue" | "emerald" | "rose" | "amber";
  reducedMotion: boolean;
  compactMode: boolean;
  highContrast: boolean;

  // 2. App Preferences
  defaultLanguage: string;
  responseLanguage: string;
  sendOnEnter: boolean;
  streamResponses: boolean;
  autoScroll: boolean;
  soundEffects: boolean;
  ambientAnimations: boolean;

  // 4. Privacy & Data
  allowDataPersonalization: boolean;

  // 5. Notifications
  notificationsEnabled: boolean;
  studyReminders: boolean;
  reminderTime: string;
  learningActivityAlerts: boolean;
  notificationSound: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "dark",
  accentColor: "neutral",
  reducedMotion: false,
  compactMode: false,
  highContrast: false,

  defaultLanguage: "en",
  responseLanguage: "auto",
  sendOnEnter: true,
  streamResponses: true,
  autoScroll: true,
  soundEffects: true,
  ambientAnimations: true,

  allowDataPersonalization: true,

  notificationsEnabled: false,
  studyReminders: true,
  reminderTime: "19:00",
  learningActivityAlerts: true,
  notificationSound: true,
};

const STORAGE_KEY = "comega_user_preferences_v1";

/* ─── Onboarding persistence ─── */

export interface OnboardingState {
  completed: boolean;
  name?: string;
  subjects?: string[];
  level?: string;
  goal?: string;
  dailyGoal?: string;
  skipped?: boolean;
}

const ONBOARDING_KEY = "comega_onboarding_v1";

export function getStoredOnboarding(): OnboardingState {
  if (typeof window === "undefined") return { completed: false };
  try {
    const raw = localStorage.getItem(ONBOARDING_KEY);
    if (!raw) return { completed: false };
    return JSON.parse(raw);
  } catch {
    return { completed: false };
  }
}

export function saveOnboarding(partial: Partial<OnboardingState>): void {
  if (typeof window === "undefined") return;
  try {
    const current = getStoredOnboarding();
    const updated = { ...current, ...partial };
    localStorage.setItem(ONBOARDING_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("comega:onboarding-updated", { detail: updated }));
    syncMemoryPreferences({
      ...(updated.goal ? { preparingFor: updated.goal } : {}),
      ...(updated.dailyGoal ? { dailyGoal: updated.dailyGoal } : {}),
      ...(updated.subjects !== undefined ? { onboardingSubjects: updated.subjects.join(", ") } : {}),
      ...(updated.level !== undefined ? { onboardingLevel: updated.level } : {}),
      ...(updated.goal !== undefined ? { onboardingGoal: updated.goal } : {}),
    });
  } catch {
    /* storage unavailable — onboarding state will reset on reload */
  }
}

export function clearOnboarding(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(ONBOARDING_KEY);
  } catch {}
}

/* ─── Onboarding answers (account + local) ─── */

export const ONBOARDING_SETUP_PATH = "/onboarding/setup";
export const ONBOARDING_VERSION = 1;

export interface OnboardingAnswers {
  subjects: string[];
  level: string;
  goal: string;
  skipped: boolean;
}

/** Account-level completion/answers live in Supabase auth user_metadata. */
export function getOnboardingFromMetadata(
  metadata: Record<string, unknown> | null | undefined
): (OnboardingAnswers & { completedAt: string }) | null {
  if (!metadata || metadata.onboarding_completed_version !== ONBOARDING_VERSION) return null;
  const subjects = Array.isArray(metadata.onboarding_subjects)
    ? metadata.onboarding_subjects.filter((value): value is string => typeof value === "string")
    : [];
  return {
    subjects,
    level: typeof metadata.onboarding_level === "string" ? metadata.onboarding_level : "",
    goal: typeof metadata.onboarding_goal === "string" ? metadata.onboarding_goal : "",
    skipped: metadata.onboarding_skipped === true,
    completedAt: typeof metadata.onboarding_completed_at === "string" ? metadata.onboarding_completed_at : "",
  };
}

/** Accounts created before the terms/onboarding rollout are existing users. */
export function isLegacyAccount(createdAt: string | null | undefined): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  const rollout = Date.parse(TERMS_ROLLOUT_AT);
  return Number.isFinite(created) && Number.isFinite(rollout) && created < rollout;
}

export function isOnboardingCompletedForUser(
  userId: string | null | undefined,
  metadata?: Record<string, unknown> | null,
  createdAt?: string | null
): boolean {
  if (!userId) return false;
  if (isLegacyAccount(createdAt)) return true;
  if (getOnboardingFromMetadata(metadata)) return true;
  return getStoredOnboarding().completed;
}

/** Persist onboarding answers on the signed-in user's account (auth user_metadata). */
export async function saveOnboardingToAccount(
  userId: string,
  answers: OnboardingAnswers,
  completedAt: string = new Date().toISOString()
): Promise<{ success: boolean; completedAt: string; error?: string }> {
  if (typeof window === "undefined" || !userId) {
    return { success: false, completedAt, error: "No signed-in user." };
  }
  if (!isSupabaseConfigured()) {
    return { success: false, completedAt, error: "Supabase is not configured." };
  }
  try {
    const { error } = await supabase.auth.updateUser({
      data: {
        onboarding_completed_version: ONBOARDING_VERSION,
        onboarding_completed_at: completedAt,
        onboarding_subjects: answers.subjects,
        onboarding_level: answers.level || null,
        onboarding_goal: answers.goal || null,
        onboarding_skipped: answers.skipped,
      },
    });
    if (error) return { success: false, completedAt, error: error.message };
    return { success: true, completedAt };
  } catch (err) {
    return {
      success: false,
      completedAt,
      error: err instanceof Error ? err.message : "Failed to save onboarding.",
    };
  }
}

/* ─── Guest skip (login "Skip for now", this session only) ─── */

export const GUEST_SKIP_KEY = "comega_guest_skip_v1";

export function markGuestSkip(): void {
  if (typeof window === "undefined") return;
  try { sessionStorage.setItem(GUEST_SKIP_KEY, "1"); } catch {}
}

export function hasGuestSkip(): boolean {
  if (typeof window === "undefined") return false;
  try { return sessionStorage.getItem(GUEST_SKIP_KEY) === "1"; } catch { return false; }
}

export function clearGuestSkip(): void {
  if (typeof window === "undefined") return;
  try { sessionStorage.removeItem(GUEST_SKIP_KEY); } catch {}
}

/* ─── Terms & Privacy acceptance (desktop first-run gate) ─── */

export const TERMS_ACCEPT_PATH = "/terms/accept";
export { TERMS_VERSION } from "@/lib/legal";

export interface TermsAcceptance {
  version: number;
  userId: string;
  acceptedAt: string;
  marketingOptIn: boolean;
}

const TERMS_KEY = "comega_terms_accepted_v1";

export function getStoredTermsAcceptance(): TermsAcceptance | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TERMS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TermsAcceptance>;
    if (!parsed || typeof parsed.userId !== "string" || typeof parsed.version !== "number") return null;
    return {
      version: parsed.version,
      userId: parsed.userId,
      acceptedAt: typeof parsed.acceptedAt === "string" ? parsed.acceptedAt : "",
      marketingOptIn: Boolean(parsed.marketingOptIn),
    };
  } catch {
    return null;
  }
}

/** Account-level acceptance lives in Supabase auth user_metadata. */
export function getTermsAcceptanceFromMetadata(
  metadata: Record<string, unknown> | null | undefined
): TermsAcceptance | null {
  if (!metadata) return null;
  const version = metadata.terms_accepted_version;
  if (typeof version !== "number") return null;
  return {
    version,
    userId: "",
    acceptedAt: typeof metadata.terms_accepted_at === "string" ? metadata.terms_accepted_at : "",
    marketingOptIn: metadata.terms_marketing_opt_in === true,
  };
}

/**
 * Acceptance is per signed-in user, so switching accounts re-prompts.
 * Account metadata is authoritative; the local copy is a same-device fallback
 * (e.g. metadata not yet refreshed after a successful save).
 */
export function isTermsAcceptedForUser(
  userId: string | null | undefined,
  metadata?: Record<string, unknown> | null,
  createdAt?: string | null
): boolean {
  if (!userId) return false;
  if (isLegacyAccount(createdAt)) return true;
  if (getTermsAcceptanceFromMetadata(metadata)?.version === TERMS_VERSION) return true;
  const stored = getStoredTermsAcceptance();
  return stored?.version === TERMS_VERSION && stored.userId === userId;
}

export function saveTermsAcceptance(
  userId: string,
  marketingOptIn: boolean,
  acceptedAt: string = new Date().toISOString()
): void {
  if (typeof window === "undefined" || !userId) return;
  const acceptance: TermsAcceptance = {
    version: TERMS_VERSION,
    userId,
    acceptedAt,
    marketingOptIn,
  };
  try {
    localStorage.setItem(TERMS_KEY, JSON.stringify(acceptance));
    window.dispatchEvent(new CustomEvent("comega:terms-updated", { detail: acceptance }));
  } catch {
    /* storage unavailable — account metadata still carries the acceptance */
  }
}

/** Persist acceptance on the signed-in user's account (auth user_metadata). */
export async function saveTermsAcceptanceToAccount(
  userId: string,
  marketingOptIn: boolean,
  acceptedAt: string = new Date().toISOString()
): Promise<{ success: boolean; acceptedAt: string; error?: string }> {
  if (typeof window === "undefined" || !userId) {
    return { success: false, acceptedAt, error: "No signed-in user." };
  }
  if (!isSupabaseConfigured()) {
    return { success: false, acceptedAt, error: "Supabase is not configured." };
  }
  try {
    const { error } = await supabase.auth.updateUser({
      data: {
        terms_accepted_version: TERMS_VERSION,
        terms_accepted_at: acceptedAt,
        terms_marketing_opt_in: marketingOptIn,
      },
    });
    if (error) return { success: false, acceptedAt, error: error.message };
    return { success: true, acceptedAt };
  } catch (err) {
    return {
      success: false,
      acceptedAt,
      error: err instanceof Error ? err.message : "Failed to save terms acceptance.",
    };
  }
}

/** Post-auth destination once signed in: login -> terms -> onboarding -> tutor. */
export function getDesktopPostAuthRoute(
  userId: string | null | undefined,
  metadata?: Record<string, unknown> | null,
  createdAt?: string | null
): string {
  if (!userId) return "/login";
  if (!isTermsAcceptedForUser(userId, metadata, createdAt)) return TERMS_ACCEPT_PATH;
  return isOnboardingCompletedForUser(userId, metadata, createdAt) ? "/tutor" : ONBOARDING_SETUP_PATH;
}

/** Accent swatches shown in Settings. Neutral is the default brand accent. */
export const ACCENT_COLORS: { id: UserPreferences["accentColor"]; label: string; hex: string }[] = [
  { id: "neutral", label: "Neutral", hex: "#F4F4F5" },
  { id: "blue", label: "Blue", hex: "#579BFF" },
  { id: "emerald", label: "Emerald", hex: "#55C98A" },
  { id: "rose", label: "Rose", hex: "#F43F5E" },
  { id: "amber", label: "Amber", hex: "#E8C65A" },
];

/**
 * Get current preferences from localStorage (with defaults)
 */
export function getStoredPreferences(): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    // Migrate the old purple default to the neutral brand accent.
    if (parsed.accentColor === "purple") parsed.accentColor = "neutral";
    return { ...DEFAULT_PREFERENCES, ...parsed };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/** Nearest successfully detected tutor language, reused by quizzes and cards. */
const LAST_LANGUAGE_KEY = "comega_last_detected_language";
export type ResponseLanguage = "en" | "hi" | "hinglish";

function normalizeResponseLanguage(value: unknown): ResponseLanguage | null {
  return value === "en" || value === "hi" || value === "hinglish" ? value : null;
}

/** Remembers the language the student actually wrote in (auto mode only). */
export function rememberDetectedLanguage(language: string): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeResponseLanguage(language);
  if (!normalized) return;
  try {
    localStorage.setItem(LAST_LANGUAGE_KEY, normalized);
  } catch {
    /* storage unavailable — detection still works per-request */
  }
}

/**
 * Language every generator should use: an explicit setting always wins,
 * otherwise the student's most recent detected language, then English.
 */
export function getEffectiveResponseLanguage(): ResponseLanguage {
  if (typeof window === "undefined") return "en";
  const explicit = normalizeResponseLanguage(getStoredPreferences().responseLanguage);
  if (explicit) return explicit;
  try {
    return normalizeResponseLanguage(localStorage.getItem(LAST_LANGUAGE_KEY)) || "en";
  } catch {
    return "en";
  }
}

/**
 * Save preferences locally and apply DOM effects (theme, accents, reduced motion)
 */
export function savePreferences(prefs: UserPreferences): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    applyThemeAndAppearance(prefs);
    window.dispatchEvent(new CustomEvent("comega:preferences-updated", { detail: prefs }));
    syncMemoryPreferences();
  } catch (err) {
    console.error("Failed to save preferences:", err);
  }
}

/**
 * Apply theme, accent colors, and accessibility attributes to <html>
 */
export function applyThemeAndAppearance(prefs: UserPreferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  // 1. Theme
  if (prefs.theme === "light") {
    root.classList.remove("dark");
  } else if (prefs.theme === "dark") {
    root.classList.add("dark");
  } else {
    // System
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (prefersDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }

  // 2. Accent Color variable
  const accentHexes: Record<UserPreferences["accentColor"], string> = {
    neutral: "#F4F4F5",
    blue: "#579BFF",
    emerald: "#55C98A",
    rose: "#F43F5E",
    amber: "#E8C65A",
  };
  root.style.setProperty("--comega-accent", accentHexes[prefs.accentColor] || "#F4F4F5");
  root.dataset.accent = prefs.accentColor;

  // 3. Accessibility
  if (prefs.reducedMotion) {
    root.classList.add("reduce-motion");
  } else {
    root.classList.remove("reduce-motion");
  }

  if (prefs.compactMode) {
    root.classList.add("compact-ui");
  } else {
    root.classList.remove("compact-ui");
  }

  if (prefs.highContrast) {
    root.classList.add("high-contrast");
  } else {
    root.classList.remove("high-contrast");
  }
}

/**
 * React Hook to manage preferences with real-time synchronization
 */
export function usePreferences() {
  // Start from deterministic defaults on both server and client, then hydrate
  // from localStorage after mount to avoid an SSR/client markup mismatch.
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    // Initial DOM sync with stored preferences
    const stored = getStoredPreferences();
    setPreferences(stored);
    applyThemeAndAppearance(stored);

    const handleUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<UserPreferences>;
      if (customEvent.detail) {
        setPreferences(customEvent.detail);
      } else {
        setPreferences(getStoredPreferences());
      }
    };

    window.addEventListener("comega:preferences-updated", handleUpdate);
    return () => window.removeEventListener("comega:preferences-updated", handleUpdate);
  }, []);

  const updatePreference = useCallback(<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
    setPreferences((prev) => {
      const updated = { ...prev, [key]: value };
      savePreferences(updated);
      return updated;
    });
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_PREFERENCES);
    savePreferences(DEFAULT_PREFERENCES);
  }, []);

  return {
    preferences,
    updatePreference,
    resetPreferences,
  };
}
