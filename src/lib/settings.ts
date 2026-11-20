"use client";

import { useState, useEffect, useCallback } from "react";

export interface UserPreferences {
  // 1. Appearance
  theme: "dark" | "light" | "system";
  accentColor: "purple" | "blue" | "emerald" | "rose" | "amber";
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
  accentColor: "purple",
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

/**
 * Get current preferences from localStorage (with defaults)
 */
export function getStoredPreferences(): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFERENCES;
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
    purple: "#8B5CF6",
    blue: "#3B82F6",
    emerald: "#10B981",
    rose: "#F43F5E",
    amber: "#F59E0B",
  };
  root.style.setProperty("--comega-accent", accentHexes[prefs.accentColor] || "#8B5CF6");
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
  const [preferences, setPreferences] = useState<UserPreferences>(() => getStoredPreferences());

  useEffect(() => {
    // Initial DOM sync with stored preferences
    applyThemeAndAppearance(getStoredPreferences());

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
