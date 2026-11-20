"use client";

import { supabase } from "@/lib/supabase";
import type { StudySection, StudySessionTrackerOptions } from "@/types/study-session";

const IDLE_TIMEOUT_MS = 60_000;
const HEARTBEAT_SECONDS = 15;
const MAX_TICK_GAP_MS = 2_500;
const RETRY_DELAY_MS = 5_000;

type TrackerAction = "start" | "heartbeat" | "pause" | "complete";
interface PendingHeartbeat {
  id: string;
  seconds: number;
  activeFrom: number;
  activeUntil: number;
}
interface PersistedTrackerState {
  sessionId: string;
  pending: PendingHeartbeat[];
  unflushedMilliseconds: number;
  unflushedStartedAt: number | null;
}
interface TrackerResponse {
  sessionId?: string;
  accepted?: boolean;
  error?: string;
}

function createId(): string {
  return crypto.randomUUID();
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isPendingHeartbeat(value: unknown): value is PendingHeartbeat {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PendingHeartbeat>;
  return isUuid(candidate.id) && Number.isInteger(candidate.seconds) &&
    Number(candidate.seconds) >= 1 && Number(candidate.seconds) <= HEARTBEAT_SECONDS &&
    Number.isFinite(candidate.activeFrom) && Number.isFinite(candidate.activeUntil) &&
    Number(candidate.activeUntil) - Number(candidate.activeFrom) === Number(candidate.seconds) * 1000;
}

/**
 * A section adapter should call recordLearningActivity only after a meaningful
 * learning action. The tracker never starts merely because a page was opened.
 */
export class StudySessionTracker {
  private readonly userId: string;
  private readonly section: StudySection;
  private readonly subjectId: string | null;
  private readonly storageKey: string;
  private sessionId: string;
  private trackerId: string;
  private pending: PendingHeartbeat[];
  private unflushedMilliseconds: number;
  private unflushedStartedAt: number | null;
  private lastActivityAt = 0;
  private lastTickAt = 0;
  private lastTickWallAt = 0;
  private locallyActive = false;
  private serverClaimed = false;
  private blockedByAnotherTab = false;
  private disposed = false;
  private tickTimer: number | null = null;
  private startPromise: Promise<boolean> | null = null;
  private flushPromise: Promise<boolean> | null = null;
  private listenersAttached = false;
  private nextRetryAt = 0;
  private waitingForLease = false;

  constructor(options: StudySessionTrackerOptions) {
    if (typeof window === "undefined") {
      throw new Error("StudySessionTracker must be created in the browser");
    }
    if (!options.userId) throw new Error("An authenticated user is required");

    this.userId = options.userId;
    this.section = options.section;
    this.subjectId = options.subjectId || null;
    this.storageKey = [
      "comega:study-session:v1",
      encodeURIComponent(this.userId),
      this.section,
      encodeURIComponent(this.subjectId || "none"),
    ].join(":");

    // In-memory IDs distinguish duplicated tabs even when sessionStorage is cloned.
    this.trackerId = createId();

    const persisted = this.readState();
    this.sessionId = persisted?.sessionId || createId();
    this.pending = persisted?.pending || [];
    this.unflushedMilliseconds = persisted?.unflushedMilliseconds || 0;
    this.unflushedStartedAt = persisted?.unflushedStartedAt ?? null;
    this.persistState();
  }

  /** Start or resume only after the caller observes a meaningful learning action. */
  async recordLearningActivity(): Promise<boolean> {
    if (this.disposed || document.visibilityState === "hidden") return false;

    const now = performance.now();
    if (!this.locallyActive && this.unflushedMilliseconds > 0) {
      this.queuePartialHeartbeat();
      this.unflushedMilliseconds = 0;
      this.unflushedStartedAt = null;
      this.persistState();
    }
    let pausedForIdle = false;
    if (this.locallyActive) pausedForIdle = this.advance(now);

    if (this.locallyActive) {
      this.lastActivityAt = now;
      return true;
    }

    if (pausedForIdle) await this.flushAndPauseOnServer();
    this.locallyActive = true;
    this.lastActivityAt = now;
    this.lastTickAt = now;
    this.lastTickWallAt = Date.now();
    this.attachListeners();
    this.startTicker();
    this.persistState();

    const claimed = await this.ensureServerSession();
    if (!claimed && (this.blockedByAnotherTab || this.waitingForLease)) {
      this.pauseLocally(this.blockedByAnotherTab);
      return false;
    }
    void this.flushPending();
    return true;
  }

  /** Pause without completing, for visibility changes or section navigation. */
  pause(): void {
    if (this.disposed) return;
    if (this.locallyActive) this.advance(performance.now(), true);
    this.queuePartialHeartbeat();
    this.pauseLocally(false);
    void this.flushAndPauseOnServer();
  }

  /** Complete the current session and prevent it from being resumed. */
  async complete(): Promise<void> {
    if (this.disposed) return;
    if (this.locallyActive) this.advance(performance.now(), true);
    this.queuePartialHeartbeat();
    this.pauseLocally(false);
    const flushed = await this.flushPending();
    if (flushed) await this.sendAction("complete");
    else await this.sendAction("pause", { keepalive: true });
    this.disposed = true;
    this.detachListeners();
    this.clearTicker();
  }

  /** Flush and pause during component cleanup; safe to call more than once. */
  dispose(): void {
    if (this.disposed) return;
    if (this.locallyActive) this.advance(performance.now(), true);
    this.queuePartialHeartbeat();
    this.pauseLocally(false);
    this.disposed = true;
    this.detachListeners();
    this.clearTicker();
    this.persistState();
    void this.flushAndPauseOnServer();
  }

  private readState(): PersistedTrackerState | null {
    try {
      const parsed: unknown = JSON.parse(sessionStorage.getItem(this.storageKey) || "null");
      if (!parsed || typeof parsed !== "object") return null;
      const state = parsed as Partial<PersistedTrackerState>;
      if (!isUuid(state.sessionId) || !Array.isArray(state.pending)) return null;
      return {
        sessionId: state.sessionId,
        pending: state.pending.filter(isPendingHeartbeat),
        unflushedMilliseconds: Number.isFinite(state.unflushedMilliseconds)
          ? Math.max(0, Math.min(HEARTBEAT_SECONDS * 1000 - 1, Number(state.unflushedMilliseconds)))
          : 0,
        unflushedStartedAt: Number.isFinite(state.unflushedStartedAt)
          ? Number(state.unflushedStartedAt)
          : null,
      };
    } catch {
      return null;
    }
  }

  private persistState(): void {
    try {
      sessionStorage.setItem(this.storageKey, JSON.stringify({
        sessionId: this.sessionId,
        pending: this.pending,
        unflushedMilliseconds: this.unflushedMilliseconds,
        unflushedStartedAt: this.unflushedStartedAt,
      } satisfies PersistedTrackerState));
    } catch {
      // Supabase remains the durable source; sessionStorage is only the retry queue.
    }
  }

  private async sendAction(
    action: TrackerAction,
    extras: {
      heartbeatId?: string;
      activeSeconds?: number;
      activeFrom?: number;
      activeUntil?: number;
      keepalive?: boolean;
    } = {}
  ): Promise<{ ok: boolean; status: number; body: TrackerResponse }> {
    try {
      const { data, error } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (error || !accessToken) return { ok: false, status: 401, body: { error: "Authentication required" } };

      const response = await fetch("/api/study-sessions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action,
          sessionId: this.sessionId,
          trackerId: this.trackerId,
          ...(action === "start" ? { section: this.section, subjectId: this.subjectId } : {}),
          ...(extras.heartbeatId ? { heartbeatId: extras.heartbeatId } : {}),
          ...(extras.activeFrom !== undefined
            ? { activeFrom: new Date(extras.activeFrom).toISOString() }
            : {}),
          ...(extras.activeUntil !== undefined
            ? { activeUntil: new Date(extras.activeUntil).toISOString() }
            : {}),
          ...(extras.activeSeconds ? { activeSeconds: extras.activeSeconds } : {}),
        }),
        keepalive: extras.keepalive,
      });
      const body = await response.json().catch(() => ({})) as TrackerResponse;
      return { ok: response.ok, status: response.status, body };
    } catch {
      return { ok: false, status: 0, body: { error: "Network unavailable" } };
    }
  }

  private async ensureServerSession(): Promise<boolean> {
    if (this.serverClaimed) return true;
    if (this.blockedByAnotherTab) return false;
    if (Date.now() < this.nextRetryAt) return false;
    if (this.startPromise) return this.startPromise;

    this.startPromise = (async () => {
      this.waitingForLease = false;
      const result = await this.sendAction("start");
      if (result.ok && result.body.sessionId) {
        this.sessionId = result.body.sessionId;
        this.serverClaimed = true;
        this.waitingForLease = false;
        this.nextRetryAt = 0;
        this.persistState();
        return true;
      }
      if (result.status === 409) {
        this.waitingForLease = true;
        this.nextRetryAt = Date.now() + RETRY_DELAY_MS;
      }
      else this.nextRetryAt = Date.now() + RETRY_DELAY_MS;
      return false;
    })();

    try {
      return await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  private async flushPending(): Promise<boolean> {
    if (this.flushPromise) return this.flushPromise;
    this.flushPromise = (async () => {
      if (!this.pending.length) return true;
      if (this.blockedByAnotherTab || !(await this.ensureServerSession())) return false;

      while (this.pending.length && !this.blockedByAnotherTab) {
        const heartbeat = this.pending[0];
        const result = await this.sendAction("heartbeat", {
          heartbeatId: heartbeat.id,
          activeSeconds: heartbeat.seconds,
          activeFrom: heartbeat.activeFrom,
          activeUntil: heartbeat.activeUntil,
        });
        if (result.status === 409) {
          this.serverClaimed = false;
          this.waitingForLease = true;
          this.nextRetryAt = Date.now() + RETRY_DELAY_MS;
          this.pauseLocally(false);
          return false;
        }
        if (result.status === 410) {
          this.blockedByAnotherTab = true;
          this.pauseLocally(true);
          return false;
        }
        if (!result.ok) {
          this.nextRetryAt = Date.now() + RETRY_DELAY_MS;
          return false;
        }

        // A duplicate ID is a successful no-op; it was committed by an earlier retry.
        this.pending.shift();
        this.nextRetryAt = 0;
        this.persistState();
      }
      return !this.blockedByAnotherTab;
    })();

    try {
      return await this.flushPromise;
    } finally {
      this.flushPromise = null;
    }
  }

  private async flushAndPauseOnServer(): Promise<void> {
    await this.flushPending();
    await this.sendAction("pause", { keepalive: true });
    this.serverClaimed = false;
  }

  private advance(now: number, forcePause = false): boolean {
    if (!this.locallyActive) return false;
    const elapsed = now - this.lastTickAt;
    const idleDeadline = this.lastActivityAt + IDLE_TIMEOUT_MS;
    const activeUntil = Math.min(now, idleDeadline);
    const wallNow = Date.now();

    if (elapsed > MAX_TICK_GAP_MS && this.unflushedMilliseconds > 0) {
      this.queuePartialHeartbeat();
      this.unflushedMilliseconds = 0;
      this.unflushedStartedAt = null;
    }

    if (elapsed > 0 && elapsed <= MAX_TICK_GAP_MS && document.visibilityState !== "hidden") {
      const activeMilliseconds = Math.max(0, activeUntil - this.lastTickAt);
      if (activeMilliseconds > 0) {
        if (this.unflushedStartedAt === null) this.unflushedStartedAt = this.lastTickWallAt;
        this.unflushedMilliseconds += Math.min(activeMilliseconds, MAX_TICK_GAP_MS);
        this.queueWholeHeartbeats();
      }
    }
    this.lastTickAt = now;
    this.lastTickWallAt = wallNow;

    if (forcePause || now >= idleDeadline || document.visibilityState === "hidden") {
      this.queuePartialHeartbeat();
      this.pauseLocally(false);
      return true;
    }
    this.persistState();
    return false;
  }

  private queueWholeHeartbeats(): void {
    while (this.unflushedMilliseconds >= HEARTBEAT_SECONDS * 1000) {
      const activeFrom = this.unflushedStartedAt ?? Date.now() - this.unflushedMilliseconds;
      const activeUntil = activeFrom + HEARTBEAT_SECONDS * 1000;
      this.pending.push({
        id: createId(),
        seconds: HEARTBEAT_SECONDS,
        activeFrom,
        activeUntil,
      });
      this.unflushedStartedAt = activeUntil;
      this.unflushedMilliseconds -= HEARTBEAT_SECONDS * 1000;
    }
    if (this.unflushedMilliseconds === 0) this.unflushedStartedAt = null;
    this.persistState();
  }

  private queuePartialHeartbeat(): void {
    const seconds = Math.floor(this.unflushedMilliseconds / 1000);
    if (seconds > 0) {
      const activeFrom = this.unflushedStartedAt ?? Date.now() - this.unflushedMilliseconds;
      const activeUntil = activeFrom + seconds * 1000;
      this.pending.push({ id: createId(), seconds, activeFrom, activeUntil });
      this.unflushedMilliseconds -= seconds * 1000;
      this.unflushedStartedAt = this.unflushedMilliseconds > 0 ? activeUntil : null;
    }
    this.persistState();
  }

  private pauseLocally(discardPending: boolean): void {
    this.locallyActive = false;
    this.clearTicker();
    if (discardPending) {
      this.pending = [];
    }
    this.unflushedMilliseconds = 0;
    this.unflushedStartedAt = null;
    this.persistState();
  }

  private startTicker(): void {
    this.clearTicker();
    this.tickTimer = window.setInterval(() => {
      if (this.advance(performance.now())) void this.flushAndPauseOnServer();
      else void this.flushPending();
    }, 1000);
  }

  private clearTicker(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private attachListeners(): void {
    if (this.listenersAttached) return;
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    window.addEventListener("pointerdown", this.handleInteraction, { capture: true, passive: true });
    window.addEventListener("keydown", this.handleInteraction, { capture: true });
    window.addEventListener("input", this.handleInteraction, { capture: true });
    window.addEventListener("scroll", this.handleInteraction, { capture: true, passive: true });
    window.addEventListener("pagehide", this.handlePageHide);
    this.listenersAttached = true;
  }

  private detachListeners(): void {
    if (!this.listenersAttached) return;
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    window.removeEventListener("pointerdown", this.handleInteraction, true);
    window.removeEventListener("keydown", this.handleInteraction, true);
    window.removeEventListener("input", this.handleInteraction, true);
    window.removeEventListener("scroll", this.handleInteraction, true);
    window.removeEventListener("pagehide", this.handlePageHide);
    this.listenersAttached = false;
  }

  private handleInteraction = () => {
    void this.recordLearningActivity();
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") this.pause();
  };

  private handlePageHide = () => this.dispose();
}

export function createStudySessionTracker(options: StudySessionTrackerOptions): StudySessionTracker {
  return new StudySessionTracker(options);
}
