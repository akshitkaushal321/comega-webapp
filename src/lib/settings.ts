"use client";

import { useState, useEffect, useCallback } from "react";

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
  goal?: string;
  dailyGoal?: string;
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
