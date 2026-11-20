"use client";

import { CpieCore } from "@/lib/cpie/core";
import { DefaultDecisionMaker } from "@/lib/cpie/decision-response";
import { DeterministicDataInterpreter } from "@/lib/cpie/data-interpretation";
import { InMemoryIntelligenceSharing } from "@/lib/cpie/intelligence-sharing";
import type { DashboardSourceData } from "@/lib/services/dashboard-aggregation";
import { aggregateDashboardData } from "@/lib/services/dashboard-aggregation";
import type { Assignment, AssignmentStatus } from "@/types/dashboard";
import type { ComegaEvent, ComegaEventType, ComegaSection, JsonValue } from "@/types/backend";
import { getStoredQuizAttempts } from "@/lib/starter-data";
import { getSubjectColorAt } from "@/lib/ui/subject-color";

/** Browser-memory testing identity. It is deliberately separate from Supabase user records. */
export const TEMPORARY_DASHBOARD_USER_ID = "akshit-test-session";
export const isTemporaryDashboardEnabled = process.env.NODE_ENV !== "production";

interface TemporarySession { subjectId: string | null; section: ComegaSection; startedAt: string; activeSeconds: number; status: "active" | "paused"; }
interface TemporarySubject { id: string; title: string; color: string; }
interface TemporaryDashboardState {
  sessionId: string;
  events: ComegaEvent[];
  sessions: TemporarySession[];
  subjects: Map<string, TemporarySubject>;
  assignments: Assignment[];
  eventKeys: Set<string>;
  sharing: InMemoryIntelligenceSharing;
  cpie: CpieCore;
  seeded: Promise<void>;
  sequence: number;
  activeSection: ComegaSection | null;
  activeSubjectId: string | null;
  lastInteractionAt: number;
  lastTickAt: number;
  lastBroadcastAt: number;
}

function newState(now = new Date()): TemporaryDashboardState {
  const sessionId = "test-" + now.getTime() + "-" + Math.random().toString(36).slice(2, 8);
  const sharing = new InMemoryIntelligenceSharing({ maxEvents: 200 });
  const state: TemporaryDashboardState = {
    sessionId,
    events: [],
    sessions: [],
    subjects: new Map(),
    assignments: [],
    eventKeys: new Set(),
    sharing,
    cpie: new CpieCore({ events: sharing, repository: sharing, interpreter: new DeterministicDataInterpreter(), decisions: new DefaultDecisionMaker() }),
    seeded: Promise.resolve(),
    sequence: 0,
    activeSection: null,
    activeSubjectId: null,
    lastInteractionAt: Date.now(),
    lastTickAt: Date.now(),
    lastBroadcastAt: Date.now(),
  };
  return state;
}

let state = newState();

function notifyUpdate(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("comega:temporary-dashboard-updated"));
}

function startActiveSession(section: ComegaSection, subjectId: string | null): void {
  state.activeSection = section;
  state.activeSubjectId = subjectId;
  state.lastInteractionAt = Date.now();
  const latest = state.sessions.at(-1);
  if (latest?.status === "active" && latest.section === section && latest.subjectId === subjectId) return;
  state.sessions.push({ section, subjectId, startedAt: new Date().toISOString(), activeSeconds: 0, status: "active" });
  state.lastTickAt = Date.now();
}

function broadcastInteraction(): void {
  if (typeof document === "undefined" || document.visibilityState !== "visible") return;
  state.lastInteractionAt = Date.now();
  const current = state.sessions.at(-1);
  if (state.activeSection && current?.status !== "active") startActiveSession(state.activeSection, state.activeSubjectId);
}

function tickActiveSession(): void {
  if (typeof document === "undefined") return;
  const now = Date.now();
  const current = state.sessions.at(-1);
  if (document.visibilityState !== "visible" || !current || current.status !== "active" || now - state.lastInteractionAt > 60_000) {
    if (current?.status === "active") current.status = "paused";
    state.lastTickAt = now;
    if (now - state.lastBroadcastAt > 15_000) { state.lastBroadcastAt = now; notifyUpdate(); }
    return;
  }
  current.activeSeconds += Math.min(2, Math.max(0, now - state.lastTickAt) / 1000);
  state.lastTickAt = now;
  if (now - state.lastBroadcastAt > 15_000) { state.lastBroadcastAt = now; notifyUpdate(); }
}

let browserTrackerInstalled = false;
function ensureBrowserTracker(): void {
  if (browserTrackerInstalled || typeof window === "undefined") return;
  browserTrackerInstalled = true;
  window.addEventListener("pointerdown", broadcastInteraction, { passive: true, capture: true });
  window.addEventListener("keydown", broadcastInteraction, { passive: true, capture: true });
  window.addEventListener("touchstart", broadcastInteraction, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => {
    const latest = state.sessions.at(-1);
    if (document.visibilityState !== "visible" && latest?.status === "active") latest.status = "paused";
    state.lastTickAt = Date.now();
    notifyUpdate();
  });
  window.setInterval(tickActiveSession, 1000);
}

export interface TemporaryDashboardEventInput {
  type: ComegaEventType;
  section: ComegaSection;
  resourceId: string;
  subjectId?: string | null;
  idempotencyKey?: string;
  metadata?: Record<string, JsonValue>;
}

/** Session-scoped test analytics, CPIE-validated and cleared by a full app reload. */
export async function recordTemporaryDashboardEvent(input: TemporaryDashboardEventInput): Promise<void> {
  if (!isTemporaryDashboardEnabled || typeof window === "undefined" || !input.resourceId) return;
  ensureBrowserTracker();
  await state.seeded;
  const canonicalType = input.type === "note_saved" || input.type === "note_created" ? "note" : input.type;
  const resourceKey = input.section + ":" + canonicalType + ":" + input.resourceId;
  const idempotencyKey = input.section + ":" + (input.idempotencyKey || input.resourceId);
  if (state.eventKeys.has(resourceKey) || state.eventKeys.has(idempotencyKey)) return;
  state.eventKeys.add(resourceKey);
  state.eventKeys.add(idempotencyKey);

  const metadata = input.metadata || {};
  const subjectTitle = metadata.subjectTitle;
  if (input.subjectId && typeof subjectTitle === "string" && !state.subjects.has(input.subjectId)) {
    // Give each subject its own color the first time we see it, in creation
    // order: 1st amber, 2nd red, 3rd blue, ...
    state.subjects.set(input.subjectId, {
      id: input.subjectId,
      title: subjectTitle,
      color: getSubjectColorAt(state.subjects.size),
    });
  }
  state.sequence += 1;
  const item: ComegaEvent = {
    id: state.sessionId + "-event-" + state.sequence,
    userId: TEMPORARY_DASHBOARD_USER_ID,
    section: input.section,
    type: input.type,
    subjectId: input.subjectId ?? null,
    resourceId: input.resourceId,
    occurredAt: new Date().toISOString(),
    idempotencyKey,
    metadata: { ...metadata },
  };
  const context = { userId: item.userId, requestId: state.sessionId + ":event:" + state.sequence, section: item.section, subjectId: item.subjectId ?? undefined };
  const accepted = await state.cpie.acceptEvent(context, item);
  if (!accepted.ok) {
    state.eventKeys.delete(resourceKey);
    state.eventKeys.delete(idempotencyKey);
    return;
  }
  state.events.push(item);
  await state.cpie.orchestrate({ context: { userId: item.userId, requestId: context.requestId + ":dashboard", section: "dashboard" }, query: { section: "dashboard" } });
  startActiveSession(item.section, item.subjectId ?? null);
  notifyUpdate();
}

export async function getTemporaryDashboardSummary(now = new Date()) {
  ensureBrowserTracker();
  await state.seeded;
  const userContext = { userId: TEMPORARY_DASHBOARD_USER_ID, requestId: state.sessionId + ":dashboard:" + now.getTime(), section: "dashboard" as const };
  const orchestration = await state.cpie.orchestrate({ context: userContext, query: { section: "dashboard" } });
  const uniqueFiles = new Set(state.events.filter((item) => item.type === "file_uploaded" || item.type === "pdf_saved").map((item) => item.resourceId));
  const source: DashboardSourceData = {
    userId: TEMPORARY_DASHBOARD_USER_ID,
    events: state.events.map((item) => ({ ...item, metadata: item.metadata ? { ...item.metadata } : undefined })),
    sessions: state.sessions.map((session) => ({ ...session })),
    subjects: [...state.subjects.values()],
    documentCount: uniqueFiles.size,
    assignments: state.assignments.map((assignment) => ({ ...assignment })),
    attempts: getStoredQuizAttempts(),
    decisions: orchestration.ok ? orchestration.data.decisions : [],
    isTemporary: true,
    sessionId: state.sessionId,
  };
  return aggregateDashboardData(source, now);
}

export function updateTemporaryAssignmentStatus(id: string, status: AssignmentStatus): void {
  const assignment = state.assignments.find((item) => item.id === id);
  if (!assignment) return;
  assignment.status = status;
  notifyUpdate();
}

/** Test helper: simulate a fresh application session without persisting browser data. */
export function resetTemporaryDashboardSession(now = new Date()): void {
  state = newState(now);
  state.lastInteractionAt = Date.now();
  state.lastTickAt = Date.now();
  notifyUpdate();
}
