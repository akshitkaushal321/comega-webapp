"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Bot,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Clock,
  Layers,
  Sparkles,
  FileQuestion,
  TrendingUp,
  Check,
  Calendar,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  getDashboardSummary,
  updateAssignmentStatus,
} from "@/lib/starter-data";
import type { DashboardSummary, AssignmentStatus } from "@/types/dashboard";
import { ProgressTrackingChart } from "@/components/dashboard/progress-tracking-chart";
import { StudyHeatmap } from "@/components/dashboard/study-heatmap";
import { LearningStrengthsWeaknesses } from "@/components/dashboard/learning-strengths-weaknesses";
import { PageTransition } from "@/components/layout/page-transition";
import { emptyDashboardSummary } from "@/lib/services/dashboard-aggregation";
import { formatStudyDuration } from "@/lib/format-study-duration";
import { getStableSubjectColor } from "@/lib/ui/subject-color";
import { getStoredExams } from "@/lib/planner-store";
import { supabase, isRemoteEnabled } from "@/lib/supabase";
import { daysBetween, localDay } from "@/lib/planner";
import {
  getTemporaryDashboardSummary,
  isTemporaryDashboardEnabled,
  TEMPORARY_DASHBOARD_USER_ID,
  updateTemporaryAssignmentStatus,
} from "@/lib/services/temporary-dashboard";

function AnimatedStat({
  value,
  suffix = "",
  decimals = 0,
  formatter,
}: {
  value: number;
  suffix?: string;
  decimals?: number;
  formatter?: (value: number) => string;
}) {
  const [val, setVal] = useState(value);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      const id = requestAnimationFrame(() => setVal(value));
      return () => cancelAnimationFrame(id);
    }

    let startTime: number | null = null;
    let frameId: number;

    const step = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / 850, 1);
      // easeOutCubic: 1 - Math.pow(1 - progress, 3)
      const ease = 1 - Math.pow(1 - progress, 3);
      const current = ease * value;
      setVal(decimals > 0 ? parseFloat(current.toFixed(decimals)) : Math.round(current));

      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      } else {
        setVal(value);
      }
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [value, decimals]);

  return (
    <span className="tabular-nums cm-num">
      {formatter ? formatter(val) : `${decimals > 0 ? val.toFixed(decimals) : val}${suffix}`}
    </span>
  );
}

export default function DashboardPage() {
  const { user, session } = useAuth();
  const useRemoteDashboard = Boolean(user?.id && session?.access_token);
  const useTempDashboard = isTemporaryDashboardEnabled && !useRemoteDashboard;
  const [summary, setSummary] = useState<DashboardSummary>(() => useTempDashboard
    ? emptyDashboardSummary(TEMPORARY_DASHBOARD_USER_ID)
    : useRemoteDashboard
      ? emptyDashboardSummary(user!.id)
      : getDashboardSummary());
  const [nextExam, setNextExam] = useState<{ title: string; days: number } | null>(null);
  // Remote load failure must be visible (with retry) instead of silently
  // presenting an all-zeros dashboard as if it were the user's real data.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  // True once remote data (or this user's cache) has arrived, so first-ever
  // loads show calm skeleton cards instead of a flash of zeros. Returning
  // users with a cache never see the skeleton.
  const [remoteSettled, setRemoteSettled] = useState(false);

  useEffect(() => {
    const load = () => {
      const upcoming = getStoredExams()
        .map((exam) => ({ title: exam.title, days: daysBetween(localDay(), exam.date) }))
        .filter((exam) => exam.days >= 0)
        .sort((a, b) => a.days - b.days)[0];
      setNextExam(upcoming || null);
    };
    load();
    window.addEventListener("comega_planner_updated", load);
    return () => window.removeEventListener("comega_planner_updated", load);
  }, []);

  // Instant palette: show this user's last dashboard data immediately while
  // the fresh fetch runs behind it, so the dashboard never blanks to zeros.
  useEffect(() => {
    if (!user?.id || useTempDashboard) return;
    try {
      const cached = sessionStorage.getItem(`comega_dashboard_cache_${user.id}`);
      if (cached) {
        const parsed = JSON.parse(cached) as DashboardSummary;
        if (parsed?.userId === user.id) {
          setSummary(parsed);
          setRemoteSettled(true);
        }
      }
    } catch { /* cache is best-effort */ }
  }, [user?.id, useTempDashboard]);

  useEffect(() => {
    if (useTempDashboard) {
      let cancelled = false;
      void getTemporaryDashboardSummary().then((nextSummary) => { if (!cancelled) setSummary(nextSummary); });
      return () => { cancelled = true; };
    }
    if (!user?.id || !session?.access_token) {
      return;
    }
    let cancelled = false;
    void fetch("/api/dashboard", { headers: { Authorization: `Bearer ${session.access_token}` } })
      .then(async (response) => response.ok ? response.json() as Promise<{ summary: DashboardSummary }> : null)
      .then((data) => {
        if (cancelled) return;
        setRemoteSettled(true);
        if (data?.summary?.userId === user.id) {
          setSummary(data.summary);
          setLoadError(null);
          try { sessionStorage.setItem(`comega_dashboard_cache_${user.id}`, JSON.stringify(data.summary)); } catch { /* best-effort */ }
        } else {
          setLoadError("Your dashboard data couldn't be loaded. The numbers below may be incomplete.");
        }
      })
      .catch(() => { if (!cancelled) { setRemoteSettled(true); setLoadError("Your dashboard data couldn't be loaded. Check your connection and try again."); } });
    return () => { cancelled = true; };
  }, [user?.id, session?.access_token, useTempDashboard, retryNonce]);

  // Live updates: new activity on any device refreshes the dashboard. The
  // Realtime channel covers other devices/tabs when the tables are in the
  // realtime publication; focus/visibility refetch (via the existing
  // comega_data_initialized listener) is the always-available baseline.
  useEffect(() => {
    if (!user?.id || !session?.access_token || useTempDashboard) return;

    let throttleTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshRemote = () => {
      if (throttleTimer) return;
      throttleTimer = setTimeout(() => {
        throttleTimer = null;
        window.dispatchEvent(new CustomEvent("comega_data_initialized"));
      }, 600);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") refreshRemote();
    };
    window.addEventListener("focus", refreshRemote);
    document.addEventListener("visibilitychange", onVisible);

    let channel: ReturnType<typeof supabase.channel> | null = null;
    if (isRemoteEnabled()) {
      channel = supabase
        .channel(`dashboard-live-${user.id}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "intelligence_events", filter: `user_id=eq.${user.id}` },
          refreshRemote
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "quiz_attempts", filter: `user_id=eq.${user.id}` },
          refreshRemote
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "study_sessions", filter: `user_id=eq.${user.id}` },
          refreshRemote
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener("focus", refreshRemote);
      document.removeEventListener("visibilitychange", onVisible);
      if (throttleTimer) clearTimeout(throttleTimer);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [user?.id, session?.access_token, useTempDashboard]);

  // Listen to cross-section store mutations (batched with rAF to prevent event-storm lag)
  useEffect(() => {
    let frameId: number | null = null;
    const refresh = () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        if (useTempDashboard) {
          void getTemporaryDashboardSummary().then(setSummary);
        } else if (user?.id && session?.access_token) {
          void fetch("/api/dashboard", { headers: { Authorization: `Bearer ${session.access_token}` } })
            .then(async (response) => response.ok ? response.json() as Promise<{ summary: DashboardSummary }> : null)
            .then((data) => {
              if (data?.summary?.userId === user.id) {
                setSummary(data.summary);
                try { sessionStorage.setItem(`comega_dashboard_cache_${user.id}`, JSON.stringify(data.summary)); } catch { /* best-effort */ }
              }
            })
            .catch(() => undefined);
        } else {
          setSummary(getDashboardSummary());
        }
        frameId = null;
      });
    };
    window.addEventListener("comega_data_initialized", refresh);
    window.addEventListener("comega_subjects_updated", refresh);
    window.addEventListener("comega_documents_updated", refresh);
    window.addEventListener("comega_assignments_updated", refresh);
    window.addEventListener("comega_outputs_updated", refresh);
    window.addEventListener("comega_attempts_updated", refresh);
    window.addEventListener("comega_activities_updated", refresh);
    window.addEventListener("comega:temporary-dashboard-updated", refresh);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      window.removeEventListener("comega_data_initialized", refresh);
      window.removeEventListener("comega_subjects_updated", refresh);
      window.removeEventListener("comega_documents_updated", refresh);
      window.removeEventListener("comega_assignments_updated", refresh);
      window.removeEventListener("comega_outputs_updated", refresh);
      window.removeEventListener("comega_attempts_updated", refresh);
      window.removeEventListener("comega_activities_updated", refresh);
      window.removeEventListener("comega:temporary-dashboard-updated", refresh);
    };
  }, [user?.id, session?.access_token, useTempDashboard]);

  const {
    totalStudyHoursThisWeek,
    averageQuizScore,
    documentsIndexed,
    topicSignals,
    recentActivities,
    nextActions,
    assignments = [],
    progressDataset,
    subjectProgress = [],
    studyStreakDays = 0,
    studyHeatmap,
    learningInsights,
  } = summary;

  const displayName = useTempDashboard
    ? "Akshit"
    : user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split("@")[0] || "Akshit";

  const pendingAssignmentsCount = assignments.filter((a) => a.status !== "completed").length;

  // Recommended next action lives in the welcome header (reported by LearningInsights).
  const [recommendedAction, setRecommendedAction] = useState<{ text: string; href: string } | null>(null);
  const handleRecommendedActionChange = useCallback(
    (action: { text: string; href: string } | null) => {
      setRecommendedAction((prev) =>
        prev?.text === action?.text && prev?.href === action?.href ? prev : action
      );
    },
    []
  );

  const handleToggleAssignment = (id: string, currentStatus: AssignmentStatus) => {
    const nextStatus = currentStatus === "completed" ? "pending" : "completed";
    if (useTempDashboard) {
      updateTemporaryAssignmentStatus(id, nextStatus);
      void getTemporaryDashboardSummary().then(setSummary);
      return;
    }
    updateAssignmentStatus(id, nextStatus);
    setSummary(getDashboardSummary());
  };

  return (
    <PageTransition>
      <div className="app-page dashboard-page-layout workspace-jet-page font-sans">
        {loadError && useRemoteDashboard && (
          <div
            role="alert"
            className="order-1 col-span-12 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card-outer)] border border-[#E8C65A]/25 bg-[#E8C65A]/10 px-4 py-3"
          >
            <p className="text-[13px] leading-snug text-[#E8C65A]">{loadError}</p>
            <button
              type="button"
              onClick={() => setRetryNonce((n) => n + 1)}
              className="shrink-0 rounded-full border border-white/20 px-3 py-1 text-[12px] font-medium text-white transition-colors hover:bg-white/10"
            >
              Retry
            </button>
          </div>
        )}
        {/* ── 1. Welcome Banner ── */}
        <div style={{ "--i": 0 } as React.CSSProperties} className="order-1 col-span-12 relative overflow-hidden p-5 min-[1200px]:min-h-[120px] rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] shadow-sm flex items-center gap-4 flex-wrap transition-colors duration-200 hover:border-white/[0.16] cm-reveal">
          <div className="relative min-w-0 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2 py-px rounded-[8px] bg-[#55C98A]/10 border border-[#55C98A]/20 text-[#55C98A] text-[11px] font-medium transition-transform duration-200 hover:scale-[1.03] cursor-default cm-pop">
              <Flame className="w-3 h-3 fill-[#55C98A] animate-streak-pop" />
              <span>{useTempDashboard ? `Test data · ${studyStreakDays}-day streak` : studyStreakDays > 0 ? `${studyStreakDays}-day study streak` : "Start a study streak"}</span>
            </div>
            <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#E5E5E5] leading-tight">
              Welcome back, {displayName}
            </h1>
            <p className="text-[13px] text-[#A1A1AA] font-normal">
              {pendingAssignmentsCount > 0
                ? `You have ${pendingAssignmentsCount} upcoming ${
                    pendingAssignmentsCount === 1 ? "assignment" : "assignments"
                  } and ${documentsIndexed} study ${
                    documentsIndexed === 1 ? "file" : "files"
                  } indexed.`
                : `All caught up! You have ${documentsIndexed} study ${
                    documentsIndexed === 1 ? "file" : "files"
                  } ready in your library.`}
            </p>
            {nextExam && (
              <Link
                href="/planner"
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#579BFF] hover:underline"
              >
                Next exam in {nextExam.days} day{nextExam.days === 1 ? "" : "s"} · {nextExam.title}
                <ArrowRight className="w-3 h-3" />
              </Link>
            )}
            {recommendedAction && (
              <div className="mt-4 border-t border-white/[0.08] pt-5 space-y-1.5">
                <h3 className="text-[14px] font-semibold text-white">
                  Recommended next action
                </h3>
                <Link
                  href={recommendedAction.href}
                  className="text-[13.5px] text-[#D4D4D8] hover:text-white transition-colors block w-fit"
                >
                  {recommendedAction.text}
                </Link>
              </div>
            )}
          </div>

          <div className="relative ml-auto flex items-center gap-2.5 shrink-0 flex-wrap">
            <Link
              href="/tutor"
              className="inline-flex h-11 items-center gap-1.5 px-4 rounded-[10px] border border-white/[0.08] bg-[var(--card-surface)] hover:bg-[var(--card-bg)] text-[#E5E5E5] text-[13px] sm:text-[14px] font-medium transition-all duration-200 active:scale-95"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#579BFF]" />
              Comega AI
            </Link>
            <Link
              href="/assessment"
              className="inline-flex h-11 items-center gap-1.5 px-4 rounded-[10px] border border-white/[0.08] bg-[var(--card-surface)] hover:bg-[var(--card-bg)] text-[#E5E5E5] text-[13px] sm:text-[14px] font-medium transition-all duration-200 active:scale-95"
            >
              <FileQuestion className="w-3.5 h-3.5 text-[#E5E5E5]" />
              Practice Quiz
            </Link>
          </div>
        </div>

        {/* ── Continue studying + quick actions ── */}
        {subjectProgress.length > 0 && (
          <div style={{ "--i": 1 } as React.CSSProperties} className="order-2 col-span-12 cm-reveal">
            <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[var(--radius-card-outer)] border border-white/[0.08] bg-[var(--card-surface)] p-5 shadow-sm transition-colors duration-200 hover:border-white/[0.16]">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">Continue studying</p>
                <h2 className="mt-1 truncate text-[16px] font-medium text-white">
                  {recentActivities.find((a) => a.type === "tutor_session" || a.type === "quiz_attempt")?.title || subjectProgress[0].subjectTitle}
                </h2>
                <p className="mt-0.5 text-[12px] font-normal text-[#A1A1AA]">
                  {subjectProgress[0].subjectTitle} · {subjectProgress[0].activitySharePercent}% of tracked study time
                  {subjectProgress[0].averageAssessmentScore !== undefined ? ` · ${subjectProgress[0].averageAssessmentScore}% average score` : ""}
                </p>
                <div className="mt-2.5 h-1.5 w-44 overflow-hidden rounded-full border border-white/[0.04] bg-[#181818]">
                  <div
                    className="h-full rounded-full transition-all duration-700 cm-grow"
                    style={{
                      width: `${subjectProgress[0].activitySharePercent}%`,
                      backgroundColor: subjectProgress[0].subjectColor || getStableSubjectColor(subjectProgress[0].subjectId, subjectProgress[0].subjectTitle),
                    }}
                  />
                </div>
              </div>
              <Link
                href={`/tutor?subjectId=${encodeURIComponent(subjectProgress[0].subjectId)}${recentActivities.find((a) => a.type === "tutor_session" || a.type === "quiz_attempt")?.title ? `&topic=${encodeURIComponent(recentActivities.find((a) => a.type === "tutor_session" || a.type === "quiz_attempt")!.title)}` : ""}`}
                className="inline-flex h-11 items-center gap-1.5 rounded-[10px] bg-[#E5E5E5] px-4 text-[13px] font-medium text-[#121212] shadow-sm transition-all duration-200 hover:bg-white active:scale-[0.98]"
              >
                Continue
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}

        <div style={{ "--i": 1 } as React.CSSProperties} className="order-2 col-span-12 grid grid-cols-2 gap-3 cm-reveal lg:grid-cols-4">
          {[
            { label: "Ask AI Chat", href: "/tutor", Icon: Bot },
            { label: "Practice Quiz", href: subjectProgress[0] ? `/assessment?subjectId=${encodeURIComponent(subjectProgress[0].subjectId)}` : "/assessment", Icon: ClipboardCheck },
            { label: "Review Flashcards", href: "/flashcards", Icon: Layers },
            { label: "Open Planner", href: "/planner", Icon: CalendarDays },
          ].map(({ label, href, Icon }) => (
            <Link
              key={label}
              href={href}
              className="group flex items-center gap-2.5 rounded-[16px] border border-white/[0.08] bg-[var(--card-surface)] px-4 py-3 text-[13px] font-medium text-[#E5E5E5] shadow-sm transition-all duration-200 hover:border-white/[0.16] hover:text-white"
            >
              <Icon className="h-4 w-4 shrink-0 text-[#A1A1AA] transition-transform duration-200 group-hover:scale-110 group-hover:text-white" strokeWidth={1.75} />
              <span className="truncate">{label}</span>
            </Link>
          ))}
        </div>

        {/* ── 2. KPI Stats Grid ── */}
        {useRemoteDashboard && !remoteSettled && (
          <>
            <div className="order-2 col-span-12 grid grid-cols-1 gap-4 md:grid-cols-3" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="min-h-[124px] animate-pulse rounded-[16px] border border-white/[0.06] bg-white/[0.03]" />
              ))}
            </div>
            <div className="order-3 col-span-12 min-h-[300px] animate-pulse rounded-[var(--radius-card-outer)] border border-white/[0.06] bg-white/[0.03]" aria-hidden="true" />
          </>
        )}
        <div style={{ "--i": 1 } as React.CSSProperties} className={`order-2 col-span-12 grid grid-cols-1 md:grid-cols-3 gap-4 cm-reveal ${useRemoteDashboard && !remoteSettled ? "hidden" : ""}`}>
          <div className="app-surface-card relative min-h-[112px] sm:min-h-[124px] p-3 sm:p-4.5 rounded-[16px] bg-[var(--card-surface)] border border-white/[0.08] shadow-sm flex flex-col justify-between group overflow-hidden cm-card ui-card">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2 w-full min-w-0">
              <span className="text-[11px] sm:text-[12px] text-[#A1A1AA] font-medium truncate min-w-0" title="Average Score">
                <span className="hidden sm:inline">Average Score</span>
                <span className="sm:hidden">Avg Score</span>
              </span>
              <TrendingUp className="w-4 h-4 text-[#55C98A] stroke-[1.35] shrink-0 transition-transform duration-200 group-hover:scale-110" />
            </div>
            <div className="mt-2 sm:mt-2.5 min-w-0">
              <span className="text-[20px] sm:text-[24px] font-semibold text-[#E5E5E5] tracking-tight tabular-nums block cm-num">
                <AnimatedStat value={averageQuizScore} suffix="%" />
              </span>
              <span className="text-[10px] sm:text-[11px] text-[#71717A] block mt-0.5 font-normal truncate" title={averageQuizScore > 0 ? "Across completed quizzes" : "No quiz attempts yet"}>
                <span className="hidden sm:inline">{averageQuizScore > 0 ? "Across completed quizzes" : "No quiz attempts yet"}</span>
                <span className="sm:hidden">{averageQuizScore > 0 ? "Completed quizzes" : "No quizzes yet"}</span>
              </span>
            </div>
          </div>

          <div className="app-surface-card relative min-h-[112px] sm:min-h-[124px] p-3 sm:p-4.5 rounded-[16px] bg-[var(--card-surface)] border border-white/[0.08] shadow-sm flex flex-col justify-between group overflow-hidden cm-card ui-card">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2 w-full min-w-0">
              <span className="text-[11px] sm:text-[12px] text-[#A1A1AA] font-medium truncate min-w-0">Study Time</span>
              <Clock className="w-4 h-4 text-[#579BFF] stroke-[1.35] shrink-0 transition-transform duration-200 group-hover:scale-110" />
            </div>
            <div className="mt-2 sm:mt-2.5 min-w-0">
              <span className="text-[20px] sm:text-[24px] font-semibold text-[#E5E5E5] tracking-tight tabular-nums block cm-num">
                <AnimatedStat value={Math.round(totalStudyHoursThisWeek * 3600)} formatter={formatStudyDuration} />
              </span>
              <span className="text-[10px] sm:text-[11px] text-[#71717A] block mt-0.5 font-normal truncate">This week</span>
            </div>
          </div>

          <div className="app-surface-card relative min-h-[112px] sm:min-h-[124px] p-3 sm:p-4.5 rounded-[16px] bg-[var(--card-surface)] border border-white/[0.08] shadow-sm flex flex-col justify-between group overflow-hidden cm-card ui-card">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2 w-full min-w-0">
              <span className="text-[11px] sm:text-[12px] text-[#A1A1AA] font-medium truncate min-w-0">Study Files</span>
              <BookOpen className="w-4 h-4 text-[#D97757] stroke-[1.35] shrink-0 transition-transform duration-200 group-hover:scale-110" />
            </div>
            <div className="mt-2 sm:mt-2.5 min-w-0">
              <span className="text-[20px] sm:text-[24px] font-semibold text-[#E5E5E5] tracking-tight tabular-nums block cm-num">
                <AnimatedStat value={documentsIndexed} />
              </span>
              <span className="text-[10px] sm:text-[11px] text-[#71717A] block mt-0.5 font-normal truncate" title="Indexed documents">
                <span className="hidden sm:inline">Indexed documents</span>
                <span className="sm:hidden">Indexed files</span>
              </span>
            </div>
          </div>
        </div>

        {/* ── 3. Middle row: Study Progress + Learning Insights ── */}
        <div style={{ "--i": 2 } as React.CSSProperties} className={`order-3 col-span-12 flex min-[1200px]:col-span-8 min-[1200px]:min-h-[440px] cm-reveal ${useRemoteDashboard && !remoteSettled ? "hidden" : ""}`}>
          <ProgressTrackingChart dataset={progressDataset} subjectProgress={subjectProgress} />
        </div>
        <div className={`order-4 col-span-12 flex min-[1200px]:col-span-4 min-[1200px]:min-h-[440px] ${useRemoteDashboard && !remoteSettled ? "hidden" : ""}`}>
          <LearningStrengthsWeaknesses
            insights={learningInsights}
            fallbackTopicSignals={topicSignals}
            hideRecommendedAction
            onRecommendedActionChange={handleRecommendedActionChange}
          />
        </div>

        <div style={{ "--i": 5 } as React.CSSProperties} className="order-5 col-span-12 cm-reveal">
          <StudyHeatmap days={studyHeatmap} />
        </div>

        {subjectProgress.length > 0 && (
          <div style={{ "--i": 6 } as React.CSSProperties} className="order-7 col-span-12 space-y-3 cm-reveal">
            <div className="flex items-center justify-between">
              <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">Subject Progress</h2>
              {useTempDashboard && <span className="text-[11px] text-[#71717A]">Temporary session data</span>}
            </div>
            <div className="rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden shadow-sm cm-card ui-card">
              {subjectProgress.map((subject) => {
                // Each subject keeps its own color; never fall back to one shared blue.
                const subjectColor = subject.subjectColor
                  || getStableSubjectColor(subject.subjectId, subject.subjectTitle);
                return (
                <Link
                  key={subject.subjectId}
                  href={`/library/${encodeURIComponent(subject.subjectId)}`}
                  className="block p-4 sm:p-4.5 space-y-2 transition-colors hover:bg-white/[0.02]"
                  title={`Open ${subject.subjectTitle} in Library`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-[#E5E5E5] truncate text-[13px] sm:text-[14px]">{subject.subjectTitle}</span>
                    <span className="text-[11px] text-[#A1A1AA] tabular-nums shrink-0">{formatStudyDuration(subject.activeStudyHours * 3600)} active</span>
                  </div>
                  <div className="w-full bg-[#181818] h-1.5 rounded-full overflow-hidden border border-white/[0.04]" aria-label={`${subject.activitySharePercent}% of tracked subject study time`}>
                    <div
                      className="h-full rounded-full transition-all duration-700 cm-grow"
                      style={{ width: `${subject.activitySharePercent}%`, backgroundColor: subjectColor }}
                    />
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-[#71717A]">
                    <span>{subject.activitySharePercent}% of tracked study time</span>
                    <span>{subject.studyFiles} files</span>
                    {subject.averageAssessmentScore !== undefined && <span>{subject.averageAssessmentScore}% average score</span>}
                  </div>
                </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* ── 4. Upcoming Assignments & Tasks ── */}
        {assignments.length > 0 && (
          <div style={{ "--i": 7 } as React.CSSProperties} className="order-8 col-span-12 space-y-3 cm-reveal">
            <div className="flex items-center justify-between">
              <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
                Upcoming Assignments & Tasks
              </h2>
              <span className="text-[12px] text-[#71717A] font-normal">
                {pendingAssignmentsCount} pending
              </span>
            </div>

            <div className="rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden shadow-sm cm-card ui-card">
              {assignments.map((assign) => {
                const isDone = assign.status === "completed";
                return (
                  <div
                    key={assign.id}
                    className="p-4 sm:p-4.5 flex items-start justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleToggleAssignment(assign.id, assign.status)}
                        className={`relative mt-0.5 w-6 h-6 sm:w-5 sm:h-5 rounded-[6px] border flex items-center justify-center shrink-0 transition-all after:absolute after:-inset-2 after:content-[''] ${
                          isDone
                            ? "bg-[#55C98A] border-[#55C98A] text-[#121212]"
                            : "border-white/20 hover:border-white/40 text-transparent"
                        }`}
                        title={isDone ? "Mark as pending" : "Mark as completed"}
                        aria-label={isDone ? "Mark as pending" : "Mark as completed"}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[13px] sm:text-[14px] font-medium transition-colors ${
                              isDone ? "line-through text-[#71717A]" : "text-[#E5E5E5]"
                            }`}
                          >
                            {assign.title}
                          </span>
                          <span className="text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded-[5px] bg-[#579BFF]/10 text-[#579BFF] border border-[#579BFF]/20">
                            {assign.subjectTitle}
                          </span>
                          {assign.priority === "high" && !isDone && (
                            <span className="text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded-[5px] bg-[#E05252]/10 text-[#E05252] border border-[#E05252]/20">
                              High Priority
                            </span>
                          )}
                          {isDone && (
                            <span className="text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded-[5px] bg-[#55C98A]/10 text-[#55C98A] border border-[#55C98A]/20">
                              Done
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-[12px] sm:text-[13px] mt-1 leading-relaxed ${
                            isDone ? "text-[#52525B]" : "text-[#A1A1AA]"
                          }`}
                        >
                          {assign.description}
                        </p>
                        <div className="flex items-center gap-2 mt-2 text-[11px] text-[#71717A]">
                          <Calendar className="w-3 h-3" />
                          <span>{assign.dueDate}</span>
                        </div>
                      </div>
                    </div>

                    <Link
                      href={`/library/${assign.subjectId}`}
                      className="text-[#A1A1AA] hover:text-[#579BFF] text-[12px] sm:text-[13px] font-medium shrink-0 flex items-center gap-1 transition-colors mt-0.5"
                    >
                      <span>Subject</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── 5. Recommended Next Actions ("What's Next") ── */}
        <div style={{ "--i": 5 } as React.CSSProperties} className="order-5 col-span-12 flex min-[1200px]:col-span-6 min-[1200px]:min-h-[200px] flex-col space-y-3 cm-reveal">
          <div className="flex items-center justify-between">
            <h2 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
              Recommended for You
            </h2>
            <span className="text-[12px] text-[#71717A] font-normal">AI Study Picks</span>
          </div>

          {nextActions.length === 0 ? (
            <div className="app-empty-state flex-1 rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] text-[#71717A] text-[13px]">
              <p>No recommendations yet. Add subjects and study materials to receive personalized AI study picks.</p>
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-1 sm:grid-cols-2 gap-3">
              {nextActions.map((action, idx) => (
                <div
                  key={action.id}
                  className="p-4 sm:p-5 rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] hover:border-white/[0.18] transition-all duration-200 ease-out flex flex-col justify-between space-y-3 group shadow-sm hover:bg-[var(--card-surface)] animate-item-slide-up cm-card ui-card"
                  style={{ animationDelay: `${idx * 100}ms` }}
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[6px] bg-[#579BFF]/10 text-[#579BFF] border border-[#579BFF]/20 animate-badge-entrance cm-pop">
                        {action.subjectTitle}
                      </span>
                    </div>
                    <h3 className="text-[14px] sm:text-[15px] font-medium text-[#E5E5E5] group-hover:text-white transition-colors leading-snug">
                      {action.title}
                    </h3>
                    <p className="text-[12px] sm:text-[13px] text-[#A1A1AA] mt-1 line-clamp-2 leading-relaxed font-normal">
                      {action.description}
                    </p>
                  </div>

                  <div className="pt-2.5 flex items-center justify-between text-[12px] text-[#A1A1AA] border-t border-white/[0.06]">
                    <Link
                      href={action.href}
                      className="text-[#A1A1AA] hover:text-[#579BFF] flex items-center gap-1.5 text-[12px] sm:text-[13px] font-medium transition-colors"
                    >
                      <span>{action.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#71717A] group-hover:text-[#579BFF] group-hover:translate-x-0.5 transition-all" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── 7. Recent Activity ── */}
        <div style={{ "--i": 6 } as React.CSSProperties} className="order-6 col-span-12 flex min-[1200px]:col-span-6 min-[1200px]:min-h-[200px] flex-col space-y-3 cm-reveal">
          <div className="flex items-center justify-between">
            <h3 className="app-section-label text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
              Recent Activity
            </h3>
            <span className="text-[12px] text-[#71717A] font-normal">Last 7 days</span>
          </div>

          <div className="flex-1 rounded-[var(--radius-card-outer)] bg-[var(--card-surface)] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden shadow-sm cm-card ui-card">
            {recentActivities.length === 0 ? (
              <div className="app-empty-state text-[#71717A] text-[13px]">
                <p>No recent activity yet. Study files or complete a quiz to see your activity here.</p>
              </div>
            ) : (
              recentActivities.map((act, idx) => (
                <Link
                  key={act.id}
                  href={act.href}
                  className="px-4.5 py-3.5 flex items-center justify-between hover:bg-white/[0.02] transition-colors group animate-item-slide-up"
                  style={{ animationDelay: `${idx * 100}ms` }}
                >
                  <div className="flex items-center gap-3 min-w-0 pr-3">
                    <div className="shrink-0 transition-transform duration-200 group-hover:scale-110">
                      {act.type === "quiz_attempt" ? (
                        <CheckCircle2 className="w-5 h-5 text-[#55C98A]" />
                      ) : act.type === "tutor_session" ? (
                        <Sparkles className="w-5 h-5 text-[#579BFF]" />
                      ) : (
                        <BookOpen className="w-5 h-5 text-[#D97757]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] sm:text-[14px] font-medium text-[#E5E5E5] group-hover:text-white transition-colors truncate">
                        {act.title}
                      </div>
                      <div className="text-[12px] text-[#A1A1AA] mt-0.5">
                        {act.subjectTitle} • {act.timestamp}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {act.score !== undefined && (
                      <span className="text-[11px] font-medium text-[#55C98A] bg-[#55C98A]/10 px-2 py-0.5 rounded-[6px] border border-[#55C98A]/20 tabular-nums animate-badge-entrance cm-pop">
                        {act.score}%
                      </span>
                    )}
                    <ArrowRight className="w-3.5 h-3.5 text-[#71717A] group-hover:text-[#E5E5E5] group-hover:translate-x-0.5 transition-all" />
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
