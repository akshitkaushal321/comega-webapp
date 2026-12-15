"use client";

import { useState, useEffect, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Palette,
  Sliders,
  User,
  ShieldCheck,
  Bell,
  HelpCircle,
  Moon,
  Sun,
  Laptop,
  Check,
  LogOut,
  Trash2,
  Download,
  AlertTriangle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Sparkles,
  Volume2,
  Send,
  KeyRound,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { ACCENT_COLORS, usePreferences, clearOnboarding } from "@/lib/settings";
import {
  updateAccountProfile,
  updateAccountPassword,
  getAccountStats,
  clearAllUserChatHistory,
  deleteAllUserLearningData,
  exportUserDataAsJSON,
  submitSupportRequest,
  AccountStats,
} from "@/lib/settings-service";
import { PageTransition } from "@/components/layout/page-transition";

type SettingsSection =
  | "appearance"
  | "preferences"
  | "account"
  | "privacy"
  | "notifications"
  | "help";

export default function SettingsPage() {
  const router = useRouter();
  const { user, signOut, isConfigured } = useAuth();
  const { preferences, updatePreference, resetPreferences } = usePreferences();

  const [activeSection, setActiveSection] = useState<SettingsSection>("appearance");
  const [, startTransition] = useTransition();

  // Account form state
  const userInitialName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Akshit Kaushal";

  const [customName, setCustomName] = useState<string | null>(null);
  const displayName = customName !== null ? customName : userInitialName;

  const [isUpdatingName, setIsUpdatingName] = useState(false);
  const [nameSuccess, setNameSuccess] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  // Password state
  const [showPasswordSection, setShowPasswordSection] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Privacy & Data stats
  const [stats, setStats] = useState<AccountStats>({
    conversationCount: 0,
    messageCount: 0,
    subjectCount: 0,
  });
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [clearSuccess, setClearSuccess] = useState(false);
  // Full learning-data erasure (separate from chat-only clearing above).
  const [showDeleteDataConfirm, setShowDeleteDataConfirm] = useState(false);
  const [isDeletingData, setIsDeletingData] = useState(false);
  const [deleteDataSuccess, setDeleteDataSuccess] = useState(false);
  const [deleteDataError, setDeleteDataError] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<{ bytes: number; percent: number } | null>(null);

  // Export Data state
  const [isExporting, setIsExporting] = useState(false);

  // Sign out confirm modal
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);

  // Help & Support state
  const [expandedFaq, setExpandedFaq] = useState<number | null>(0);
  const [supportCategory, setSupportCategory] = useState<"bug" | "feature" | "general">("general");
  const [supportMessage, setSupportMessage] = useState("");
  const [isSendingSupport, setIsSendingSupport] = useState(false);
  const [supportSuccess, setSupportSuccess] = useState(false);

  // Notification Test state
  const [notificationToast, setNotificationToast] = useState<string | null>(null);

  // Load account stats
  useEffect(() => {
    getAccountStats(user?.id || "").then(setStats);
  }, [user?.id]);

  // Local storage usage (browser quota is ~5 MB; documents cache is the bulk).
  useEffect(() => {
    if (activeSection !== "privacy") return;
    try {
      let bytes = 0;
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key) bytes += (key.length + (localStorage.getItem(key)?.length ?? 0)) * 2;
      }
      setStorageInfo({ bytes, percent: Math.min(100, Math.round((bytes / (5 * 1024 * 1024)) * 100)) });
    } catch {
      setStorageInfo(null);
    }
  }, [activeSection]);

  // Restore a guest name saved during an earlier session (client-only).
  useEffect(() => {
    const guestName = window.localStorage.getItem("comega_guest_name");
    if (guestName) setCustomName(guestName);
  }, []);

  // Section Tab Navigation Config
  const NAV_SECTIONS: { id: SettingsSection; label: string; icon: React.ElementType }[] = [
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "preferences", label: "Preferences", icon: Sliders },
    { id: "account", label: "Account", icon: User },
    { id: "privacy", label: "Privacy & Data", icon: ShieldCheck },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "help", label: "Help & Support", icon: HelpCircle },
  ];

  /* ─── Handlers ────────────────────────────────────────────────────────── */

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingName(true);
    setNameSuccess(false);
    setNameError(null);

    const res = await updateAccountProfile(displayName);
    setIsUpdatingName(false);

    if (res.success) {
      setNameSuccess(true);
      setTimeout(() => setNameSuccess(false), 3000);
    } else {
      setNameError(res.error || "Failed to update name");
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(false);

    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError("Password must be at least 6 characters.");
      return;
    }

    setIsUpdatingPassword(true);
    const res = await updateAccountPassword(newPassword);
    setIsUpdatingPassword(false);

    if (res.success) {
      setPasswordSuccess(true);
      setNewPassword("");
      setConfirmPassword("");
      setTimeout(() => {
        setPasswordSuccess(false);
        setShowPasswordSection(false);
      }, 2500);
    } else {
      setPasswordError(res.error || "Failed to update password");
    }
  };

  const handleClearChatHistory = async () => {
    setIsClearing(true);
    const res = await clearAllUserChatHistory(user?.id || "");
    setIsClearing(false);
    setShowClearConfirm(false);

    if (res.success) {
      setClearSuccess(true);
      setStats((prev) => ({ ...prev, conversationCount: 0, messageCount: 0 }));
      setTimeout(() => setClearSuccess(false), 3000);
    }
  };

  const handleDeleteAllData = async () => {
    setIsDeletingData(true);
    setDeleteDataError(null);
    const res = await deleteAllUserLearningData(user?.id || "");
    setIsDeletingData(false);

    if (res.success) {
      setShowDeleteDataConfirm(false);
      setDeleteDataSuccess(true);
      setStats({ conversationCount: 0, messageCount: 0, subjectCount: 0 });
      setTimeout(() => setDeleteDataSuccess(false), 4000);
    } else {
      setDeleteDataError(res.error || "Could not delete your learning data. Please try again.");
    }
  };

  const handleExportData = async () => {
    setIsExporting(true);
    await exportUserDataAsJSON(user?.id || "");
    setIsExporting(false);
  };

  const handleSignOut = async () => {
    await signOut();
    clearOnboarding();
    router.replace("/login");
  };

  const handleSendSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportMessage.trim()) return;

    setIsSendingSupport(true);
    const res = await submitSupportRequest({
      category: supportCategory,
      email: user?.email || "student@comega.ai",
      message: supportMessage,
      userId: user?.id,
    });
    setIsSendingSupport(false);

    if (res.success) {
      setSupportSuccess(true);
      setSupportMessage("");
      setTimeout(() => setSupportSuccess(false), 4000);
    }
  };

  const handleToggleNotifications = async (enabled: boolean) => {
    if (enabled && typeof window !== "undefined" && "Notification" in window) {
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        updatePreference("notificationsEnabled", true);
        setNotificationToast("Notifications enabled successfully!");
        setTimeout(() => setNotificationToast(null), 3000);
      } else {
        updatePreference("notificationsEnabled", false);
        setNotificationToast("Notification permissions were not granted by your browser.");
        setTimeout(() => setNotificationToast(null), 3500);
      }
    } else {
      updatePreference("notificationsEnabled", false);
    }
  };

  const handleTestNotification = () => {
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification("Comega AI Study Reminder", {
        body: "Time for your daily Operating Systems study session!",
        icon: "/brand/comega-new-icon.svg",
      });
    }
    setNotificationToast("Preview notification triggered! (Check your system tray or banner)");
    setTimeout(() => setNotificationToast(null), 3000);
  };

  return (
    <PageTransition>
    <div className="settings-page flex-1 flex flex-col pt-2 pb-12 w-full">
      {/* ── Page Header ──────────────────────────────────────────────────── */}
      <div className="pb-4 mb-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] sm:text-[28px] font-semibold text-white tracking-[-0.02em] leading-tight">
            Settings
          </h1>
          <p className="text-[13px] sm:text-[14px] text-[#9B9BAA] mt-1 font-normal leading-relaxed">
            Personalize your workspace, privacy, and account
          </p>
        </div>

        <button
          onClick={resetPreferences}
          className="text-[12px] text-[#A1A1AA] hover:text-white transition-colors py-1 px-2.5 rounded-lg hover:bg-white/[0.06] font-medium whitespace-nowrap shrink-0"
          title="Restore all default settings"
        >
          Reset Defaults
        </button>
      </div>

      {/* ── Navigation Tabs ──────────────────────────────────────────────── */}
      <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-3 mb-5 -mx-1 px-1">
        {NAV_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const isActive = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              onClick={() => startTransition(() => setActiveSection(sec.id))}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13px] sm:text-[14px] font-medium shrink-0 transition-all ${
                isActive
                  ? "accent-primary text-white"
                  : "bg-white/[0.03] text-[#9B9BAA] hover:text-white hover:bg-white/[0.06] border border-white/[0.05]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* Notification Toast Message */}
      {notificationToast && (
        <div className="mb-4 p-3 rounded-xl bg-white/[0.06] border border-white/[0.12] text-[#E5E5E5] text-xs flex items-center gap-2 animate-in fade-in">
          <Sparkles className="w-4 h-4 accent-text shrink-0" />
          <span>{notificationToast}</span>
        </div>
      )}

      {/* ── SECTION 1: APPEARANCE ─────────────────────────────────────────── */}
      {activeSection === "appearance" && (
        <div className="space-y-6">
          {/* Theme Selector */}
          <SettingsCard
            title="Theme"
            description="Choose how Comega looks on your screen"
          >
            <div className="grid grid-cols-3 gap-2.5 pt-1">
              {[
                { id: "dark" as const, label: "Dark", icon: Moon },
                { id: "light" as const, label: "Light", icon: Sun },
                { id: "system" as const, label: "System", icon: Laptop },
              ].map((t) => {
                const Icon = t.icon;
                const isSelected = preferences.theme === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => updatePreference("theme", t.id)}
                    className={`flex flex-col items-center justify-center py-3.5 px-3 rounded-xl border text-xs font-medium transition-all ${
                      isSelected
                        ? "bg-white/[0.06] accent-selected text-white"
                        : "bg-white/[0.02] border-white/[0.08] text-[#9B9BAA] hover:text-white hover:bg-white/[0.05]"
                    }`}
                  >
                    <Icon className={`w-4 h-4 mb-1.5 ${isSelected ? "accent-text" : "text-[#717182]"}`} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </SettingsCard>

          {/* Accent Color */}
          <SettingsCard
            title="Accent Color"
            description="Personalize the primary highlight color across the app"
          >
            <div className="flex items-center gap-3 pt-1">
              {ACCENT_COLORS.map((col) => {
                const isSelected = preferences.accentColor === col.id;
                return (
                  <button
                    key={col.id}
                    onClick={() => updatePreference("accentColor", col.id)}
                    style={{ backgroundColor: col.hex }}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                      isSelected ? "accent-ring scale-110" : "opacity-75 hover:opacity-100"
                    }`}
                    title={col.label}
                    aria-label={`Select ${col.label} accent color`}
                  >
                    {isSelected && <Check className="w-4 h-4 text-[#0a0a0a] stroke-[2.5]" />}
                  </button>
                );
              })}
            </div>
          </SettingsCard>

          {/* Interface Appearance Preferences */}
          <SettingsCard
            title="Interface & Motion"
            description="Fine-tune visual rendering and accessibility"
          >
            <div className="space-y-4 pt-1">
              <ToggleRow
                label="Reduced Motion"
                description="Minimize UI animations, glows and transitions"
                checked={preferences.reducedMotion}
                onChange={(val) => updatePreference("reducedMotion", val)}
              />
              <ToggleRow
                label="Compact Layout"
                description="Decrease padding for denser information display"
                checked={preferences.compactMode}
                onChange={(val) => updatePreference("compactMode", val)}
              />
              <ToggleRow
                label="High Contrast"
                description="Increase contrast on text, borders and buttons"
                checked={preferences.highContrast}
                onChange={(val) => updatePreference("highContrast", val)}
              />
            </div>
          </SettingsCard>
        </div>
      )}

      {/* ── SECTION 2: APP PREFERENCES ────────────────────────────────────── */}
      {activeSection === "preferences" && (
        <div className="space-y-6">
          {/* Language Preferences */}
          <SettingsCard
            title="Languages"
            description="Configure your preferred interface and AI response languages"
          >
            <div className="space-y-3.5 pt-1">
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-white">Default App Language</label>
                <select
                  value={preferences.defaultLanguage}
                  onChange={(e) => updatePreference("defaultLanguage", e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#14141E] border border-white/10 text-white text-[13px] sm:text-[14px] focus:outline-none focus:border-white/30"
                >
                  <option value="en">English (US)</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                  <option value="hinglish">Hinglish (Conversational)</option>
                  <option value="es">Spanish (Español)</option>
                  <option value="fr">French (Français)</option>
                  <option value="de">German (Deutsch)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-white">AI Tutor Response Language</label>
                <select
                  value={preferences.responseLanguage}
                  onChange={(e) => updatePreference("responseLanguage", e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#14141E] border border-white/10 text-white text-[13px] sm:text-[14px] focus:outline-none focus:border-white/30"
                >
                  <option value="auto">Auto-detect (Match spoken/typed language)</option>
                  <option value="en">Always English</option>
                  <option value="hi">Always Hindi (Devanagari)</option>
                  <option value="hinglish">Always Hinglish (Romanized)</option>
                </select>
              </div>
            </div>
          </SettingsCard>

          {/* Chat Behaviour */}
          <SettingsCard
            title="AI Tutor Chat Behaviour"
            description="Customize interaction details during study sessions"
          >
            <div className="space-y-4 pt-1">
              <ToggleRow
                label="Stream Responses"
                description="Display AI answers word-by-word in real time"
                checked={preferences.streamResponses}
                onChange={(val) => updatePreference("streamResponses", val)}
              />
              <ToggleRow
                label="Auto-scroll to Latest Response"
                description="Automatically follow the assistant text as it generates"
                checked={preferences.autoScroll}
                onChange={(val) => updatePreference("autoScroll", val)}
              />
              <ToggleRow
                label="Send on Enter"
                description="Press Enter to send (Shift + Enter for new line)"
                checked={preferences.sendOnEnter}
                onChange={(val) => updatePreference("sendOnEnter", val)}
              />
            </div>
          </SettingsCard>

          {/* Sound & Animation */}
          <SettingsCard
            title="Sound & Atmosphere"
            description="Manage audio cues and ambient visual effects"
          >
            <div className="space-y-4 pt-1">
              <ToggleRow
                label="Sound Effects"
                description="Play subtle audio feedback on actions and messages"
                checked={preferences.soundEffects}
                onChange={(val) => updatePreference("soundEffects", val)}
              />
              <ToggleRow
                label="Ambient Background Glow"
                description="Enable multi-color celestial atmospheric glow in AI Tutor"
                checked={preferences.ambientAnimations}
                onChange={(val) => updatePreference("ambientAnimations", val)}
              />
            </div>
          </SettingsCard>
        </div>
      )}

      {/* ── SECTION 3: ACCOUNT SETTINGS ───────────────────────────────────── */}
      {activeSection === "account" && (
        <div className="space-y-6">
          {/* Profile Overview Card */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-[#1c1c1c] to-[#131313] border border-white/10 flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#3f3f46] to-[#27272a] flex items-center justify-center text-sm font-bold text-white shrink-0">
              {displayName.slice(0, 2).toUpperCase() || "AK"}
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-[15px] sm:text-[16px] font-semibold text-white truncate leading-snug">{displayName}</h2>
              <p className="text-[13px] text-[#9B9BAA] truncate font-normal mt-0.5">{user?.email || "student@comega.ai"}</p>
              <div className="flex items-center gap-2 mt-1.5">
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-white/[0.06] text-[#E5E5E5] border border-white/[0.12]">
                  Student Account
                </span>
                <span className="text-[11px] text-gray-500 font-normal">
                  {isConfigured ? "Connected to Supabase" : "Guest / Local Mode"}
                </span>
              </div>
            </div>
          </div>

          {/* Display Name Edit Form */}
          <SettingsCard
            title="Profile Information"
            description="Update how your name appears in greetings and notes"
          >
            <form onSubmit={handleSaveName} className="space-y-3 pt-1">
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-white">Full Name</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#14141E] border border-white/10 text-white text-[14px] focus:outline-none focus:border-white/30"
                  placeholder="Your Name"
                />
              </div>

              {nameError && (
                <p className="text-[13px] text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{nameError}</span>
                </p>
              )}

              {nameSuccess && (
                <p className="text-[13px] text-emerald-400 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  <span>Profile updated successfully!</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isUpdatingName}
                className="px-4 py-2 rounded-xl accent-primary text-white text-[14px] font-medium transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {isUpdatingName ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Save Changes</span>
              </button>
            </form>
          </SettingsCard>

          {/* Password Management */}
          <SettingsCard
            title="Security & Password"
            description="Manage authentication credentials for your account"
          >
            <div className="space-y-3 pt-1">
              {!showPasswordSection ? (
                <button
                  type="button"
                  onClick={() => setShowPasswordSection(true)}
                  className="px-4 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[13px] sm:text-[14px] font-medium text-white transition-all flex items-center gap-2"
                >
                  <KeyRound className="w-3.5 h-3.5 accent-text" />
                  <span>Change Account Password</span>
                </button>
              ) : (
                <form onSubmit={handleSavePassword} className="space-y-3 p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium text-white">New Password</label>
                    <div className="relative">
                      <input
                        type={showPasswordText ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3.5 py-2 pr-9 rounded-xl bg-[#14141E] border border-white/10 text-white text-[14px] focus:outline-none focus:border-white/30"
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswordText(!showPasswordText)}
                        className="absolute right-2.5 top-2.5 text-gray-400 hover:text-white"
                      >
                        {showPasswordText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium text-white">Confirm New Password</label>
                    <input
                      type={showPasswordText ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[#14141E] border border-white/10 text-white text-[14px] focus:outline-none focus:border-white/30"
                      placeholder="••••••••"
                    />
                  </div>

                  {passwordError && (
                    <p className="text-[13px] text-rose-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{passwordError}</span>
                    </p>
                  )}

                  {passwordSuccess && (
                    <p className="text-[13px] text-emerald-400 flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      <span>Password changed successfully!</span>
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={isUpdatingPassword}
                      className="px-4 py-2 rounded-xl accent-primary text-white text-[14px] font-medium transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isUpdatingPassword ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                      <span>Update Password</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPasswordSection(false)}
                      className="px-3.5 py-2 rounded-xl text-[13px] text-gray-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </SettingsCard>

          {/* Sign Out Card */}
          <div className="p-4 rounded-2xl bg-[#14141E] border border-rose-500/20 flex items-center justify-between">
            <div>
              <h2 className="text-[14px] sm:text-[15px] font-semibold text-white">Sign Out</h2>
              <p className="text-[12px] text-[#9B9BAA] mt-0.5 font-normal leading-relaxed">
                End your active session on this device
              </p>
            </div>
            <button
              onClick={() => setShowSignOutConfirm(true)}
              className="px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[13px] sm:text-[14px] font-medium transition-all flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      {/* ── SECTION 4: PRIVACY & DATA ─────────────────────────────────────── */}
      {activeSection === "privacy" && (
        <div className="space-y-6">
          {/* Data Summary Stats */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3.5 rounded-2xl bg-[#12121A] border border-white/[0.08] text-center">
              <span className="text-2xl font-bold text-white">{stats.conversationCount}</span>
              <p className="text-[12px] text-[#9B9BAA] mt-0.5 font-normal">Saved Chats</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#12121A] border border-white/[0.08] text-center">
              <span className="text-2xl font-bold text-white">{stats.messageCount}</span>
              <p className="text-[12px] text-[#9B9BAA] mt-0.5 font-normal">Total Messages</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#12121A] border border-white/[0.08] text-center">
              <span className="text-2xl font-bold text-emerald-400">{stats.subjectCount}</span>
              <p className="text-[12px] text-[#9B9BAA] mt-0.5 font-normal">Enrolled Subjects</p>
            </div>
          </div>

          {storageInfo && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#12121A] p-3.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-normal text-[#9B9BAA]">Storage on this device</span>
                <span className="tabular-nums text-[#E5E5E5]">
                  {(storageInfo.bytes / (1024 * 1024)).toFixed(1)} MB · {storageInfo.percent}%
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full border border-white/[0.06] bg-white/[0.04]">
                <div
                  className={`h-full rounded-full ${storageInfo.percent >= 85 ? "bg-[#E8C65A]" : "bg-[#55C98A]"}`}
                  style={{ width: `${Math.max(2, storageInfo.percent)}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] font-normal text-[#71717A]">
                {user
                  ? "Your account data is also saved safely on the server — this is just the offline cache on this device."
                  : "Guest data lives only in this session on this device and is cleared when you reopen the app."}
              </p>
            </div>
          )}

          {/* Chat History Management */}
          <SettingsCard
            title="Chat History Management"
            description="Manage your stored AI Tutor questions and responses"
          >
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.02] border border-white/[0.05]">
                <div>
                  <h3 className="text-[13px] sm:text-[14px] font-medium text-white">Clear All Conversations</h3>
                  <p className="text-[12px] text-gray-400 font-normal">Permanently remove all previous chat history</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowClearConfirm(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 text-[13px] font-medium transition-all flex items-center gap-1.5"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear All</span>
                </button>
              </div>

              {clearSuccess && (
                <p className="text-[13px] text-emerald-400 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  <span>Chat history has been cleared successfully!</span>
                </p>
              )}
            </div>
          </SettingsCard>

          {/* Data Controls & Export */}
          <SettingsCard
            title="Data Privacy & Export"
            description="Download a copy of your study data or adjust personalization"
          >
            <div className="space-y-4 pt-1">
              <ToggleRow
                label="AI Personalization"
                description="Allow Comega to adapt explanation depth to your recent quiz results"
                checked={preferences.allowDataPersonalization}
                onChange={(val) => updatePreference("allowDataPersonalization", val)}
              />

              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <div>
                  <h3 className="text-[13px] sm:text-[14px] font-medium text-white">Export Study Data</h3>
                  <p className="text-[12px] text-gray-400 font-normal">Download complete study history in JSON format</p>
                </div>
                <button
                  type="button"
                  onClick={handleExportData}
                  disabled={isExporting}
                  className="px-4 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[13px] sm:text-[14px] font-medium text-white transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin accent-text" /> : <Download className="w-3.5 h-3.5 accent-text" />}
                  <span>Export JSON</span>
                </button>
              </div>
            </div>
          </SettingsCard>

          {/* Full learning-data erasure */}
          <SettingsCard
            title="Delete Learning Data"
            description="Permanently erase everything Comega stores about your learning — chats, subjects, files, quiz history, flashcards, planner, and study analytics. This cannot be undone."
          >
            <div className="space-y-3 pt-1">
              {showDeleteDataConfirm ? (
                <div className="space-y-3 rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3.5">
                  <p className="text-[13px] leading-relaxed text-rose-200">
                    Delete all your learning data from this account and this device? Your sign-in account itself stays, but subjects, progress, and history will be gone everywhere.
                  </p>
                  {deleteDataError && <p className="text-[13px] text-rose-300">{deleteDataError}</p>}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDeleteAllData}
                      disabled={isDeletingData}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-1.5 text-[13px] font-medium text-white transition-all hover:bg-rose-400 disabled:opacity-50"
                    >
                      {isDeletingData ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      <span>{isDeletingData ? "Deleting…" : "Yes, delete everything"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowDeleteDataConfirm(false); setDeleteDataError(null); }}
                      disabled={isDeletingData}
                      className="rounded-lg border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-[13px] font-medium text-white transition-all hover:bg-white/[0.08] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.02] border border-white/[0.05]">
                  <div>
                    <h3 className="text-[13px] sm:text-[14px] font-medium text-white">Erase All Learning Data</h3>
                    <p className="text-[12px] text-gray-400 font-normal">Removes chats, library, assessments, flashcards, planner and analytics</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDeleteDataConfirm(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 text-[13px] font-medium transition-all flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete All</span>
                  </button>
                </div>
              )}

              {deleteDataSuccess && (
                <p className="text-[13px] text-emerald-400 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  <span>All learning data has been deleted.</span>
                </p>
              )}
              {!user?.id && !showDeleteDataConfirm && (
                <p className="text-[12px] text-gray-500 font-normal">Sign in to erase data stored against your account.</p>
              )}
            </div>
          </SettingsCard>
        </div>
      )}

      {/* ── SECTION 5: NOTIFICATIONS ──────────────────────────────────────── */}
      {activeSection === "notifications" && (
        <div className="space-y-6">
          <SettingsCard
            title="Study Reminders & Alerts"
            description="Stay on track with regular academic review prompts"
          >
            <div className="space-y-4 pt-1">
              <ToggleRow
                label="Push Notifications"
                description="Allow browser notifications for study sessions"
                checked={preferences.notificationsEnabled}
                onChange={handleToggleNotifications}
              />

              <ToggleRow
                label="Daily Study Reminders"
                description="Receive a reminder to review your enrolled subjects"
                checked={preferences.studyReminders}
                onChange={(val) => updatePreference("studyReminders", val)}
              />

              {preferences.studyReminders && (
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06] ml-2">
                  <span className="text-[13px] font-medium text-white">Daily Reminder Time</span>
                  <input
                    type="time"
                    value={preferences.reminderTime}
                    onChange={(e) => updatePreference("reminderTime", e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[#14141E] border border-white/10 text-white text-[13px] focus:outline-none focus:border-white/30"
                  />
                </div>
              )}

              <ToggleRow
                label="Learning Activity Alerts"
                description="Get notified about quiz score trends and generated notes"
                checked={preferences.learningActivityAlerts}
                onChange={(val) => updatePreference("learningActivityAlerts", val)}
              />

              <ToggleRow
                label="Notification Sounds"
                description="Play an alert sound when notifications arrive"
                checked={preferences.notificationSound}
                onChange={(val) => updatePreference("notificationSound", val)}
              />

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleTestNotification}
                  className="px-4 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[13px] sm:text-[14px] font-medium text-white transition-all flex items-center gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5 accent-text" />
                  <span>Send Test Notification</span>
                </button>
              </div>
            </div>
          </SettingsCard>
        </div>
      )}

      {/* ── SECTION 6: HELP & SUPPORT ─────────────────────────────────────── */}
      {activeSection === "help" && (
        <div className="space-y-6">
          {/* FAQs Accordion */}
          <SettingsCard
            title="Frequently Asked Questions"
            description="Find answers to common questions about using Comega"
          >
            <div className="space-y-2 pt-1">
              {[
                {
                  q: "How does Comega's AI Tutor answer from my notes?",
                  a: "Comega uses a custom system prompt that grounds responses in the subjects and documents you have uploaded in the Study Library, providing structured academic answers with source citations.",
                },
                {
                  q: "How do I create a custom practice quiz?",
                  a: "Click 'Make Quiz' on the AI Tutor home screen, or type 'Generate a quiz on [Topic]'. You can also visit the Skill Assessment section to review past scores.",
                },
                {
                  q: "How does the Multilingual Voice feature work?",
                  a: "Click the microphone button in AI Tutor and speak naturally in English, Hindi, or Hinglish. Comega transcribes your voice and responds in the appropriate script and language.",
                },
                {
                  q: "Is my chat data and profile information secure?",
                  a: "Yes. All conversations and profiles are stored with PostgreSQL Row Level Security (RLS) in Supabase. Only your authenticated user ID can read or update your study data.",
                },
              ].map((faq, idx) => {
                const isOpen = expandedFaq === idx;
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-hidden"
                  >
                    <button
                      onClick={() => setExpandedFaq(isOpen ? null : idx)}
                      className="w-full p-3.5 text-left flex items-center justify-between text-[13px] sm:text-[14px] font-medium text-white hover:bg-white/[0.04] transition-colors"
                    >
                      <span>{faq.q}</span>
                      {isOpen ? <ChevronUp className="w-3.5 h-3.5 accent-text" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-500" />}
                    </button>
                    {isOpen && (
                      <div className="px-3.5 pb-3.5 text-[13px] sm:text-[14px] text-[#9B9BAA] leading-relaxed border-t border-white/[0.04] pt-2.5 font-normal">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SettingsCard>

          {/* Contact Support & Feedback */}
          <SettingsCard
            title="Contact Support & Report a Problem"
            description="Send questions, bug reports, or feature suggestions directly"
          >
            <form onSubmit={handleSendSupport} className="space-y-3 pt-1">
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-white">Category</label>
                <select
                  value={supportCategory}
                  onChange={(e) => setSupportCategory(e.target.value as "bug" | "feature" | "general")}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#14141E] border border-white/10 text-white text-[13px] sm:text-[14px] focus:outline-none focus:border-white/30"
                >
                  <option value="general">General Support / Question</option>
                  <option value="bug">Report a Bug or Issue</option>
                  <option value="feature">Request a New Feature</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-white">Your Message</label>
                <textarea
                  rows={3}
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  placeholder="Describe your question or issue in detail..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#14141E] border border-white/10 text-white text-[13px] sm:text-[14px] placeholder-gray-500 focus:outline-none focus:border-white/30 leading-relaxed font-normal resize-none"
                />
              </div>

              {supportSuccess && (
                <p className="text-[13px] text-emerald-400 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  <span>Your message has been received! Our support team will review it.</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isSendingSupport || !supportMessage.trim()}
                className="px-4 py-2 rounded-xl accent-primary text-white text-[14px] font-medium transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {isSendingSupport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Send Message</span>
              </button>
            </form>
          </SettingsCard>

          {/* About Comega & Legal */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#12121A] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-semibold text-white">About Comega AI</h3>
                <p className="text-[12px] text-[#9B9BAA] mt-0.5 font-normal">
                  Student OS AI — Academic Intelligence Workspace
                </p>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/[0.05] text-[#E5E5E5] border border-white/[0.12] font-medium">
                v1.2.0
              </span>
            </div>

            <p className="text-[13px] sm:text-[14px] text-[#9B9BAA] leading-relaxed font-normal">
              Created and developed by <span className="text-white font-medium">Akshit Kaushal</span>. Built with Next.js, Google Gemini, and Supabase to make personalized AI learning accessible to students.
            </p>

            <div className="flex items-center gap-4 pt-2 border-t border-white/[0.06] text-[13px] text-[#9B9BAA]">
              <Link href="/privacy" className="hover:text-white transition-colors">
                Privacy Policy
              </Link>
              <span>•</span>
              <Link href="/terms" className="hover:text-white transition-colors">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ── MODALS ───────────────────────────────────────────────────────── */}

      {/* Clear Chat Confirm Modal */}
      {showClearConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
          onClick={() => setShowClearConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#14141E] border border-white/10 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-[15px] sm:text-[16px] font-semibold text-white">Clear All Chats?</h4>
                <p className="text-[13px] text-gray-400 mt-0.5 font-normal leading-relaxed">
                  This will permanently delete all your conversation history from Supabase.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="px-3.5 py-1.5 rounded-lg text-[13px] font-medium text-gray-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearChatHistory}
                disabled={isClearing}
                className="px-4 py-2 rounded-lg text-[13px] sm:text-[14px] font-medium bg-rose-600 hover:bg-rose-500 text-white transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {isClearing ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                <span>Clear All</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sign Out Confirm Modal */}
      {showSignOutConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
          onClick={() => setShowSignOutConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#14141E] border border-white/10 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/[0.06] border border-white/[0.12] flex items-center justify-center text-[#E5E5E5] shrink-0">
                <LogOut className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-[15px] sm:text-[16px] font-semibold text-white">Sign Out?</h4>
                <p className="text-[13px] text-gray-400 mt-0.5 font-normal leading-relaxed">
                  You will need to log back in to access your saved notes and history.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSignOutConfirm(false)}
                className="px-3.5 py-1.5 rounded-lg text-[13px] font-medium text-gray-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-2 rounded-lg text-[13px] sm:text-[14px] font-medium bg-rose-600 hover:bg-rose-500 text-white transition-colors"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </PageTransition>
  );
}

/* ─── Reusable Card Component ────────────────────────────────────────────── */
function SettingsCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-[#12121A] border border-white/[0.08] space-y-3">
      <div>
        <h2 className="text-[15px] sm:text-[16px] font-semibold text-white leading-snug">{title}</h2>
        {description && <p className="text-[13px] sm:text-[14px] text-[#9B9BAA] mt-1 font-normal leading-relaxed">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/* ─── Reusable Toggle Row Component ──────────────────────────────────────── */
function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex-1 min-w-0 pr-2">
        <p className="text-[13px] sm:text-[14px] font-medium text-white">{label}</p>
        <p className="text-[12px] text-[#9B9BAA] mt-0.5 leading-relaxed font-normal">{description}</p>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`w-11 h-6 rounded-full transition-colors relative shrink-0 p-0.5 ${
          checked ? "accent-toggle" : "bg-white/10"
        }`}
      >
        <div
          className={`w-5 h-5 rounded-full bg-white transition-transform shadow-md ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}
