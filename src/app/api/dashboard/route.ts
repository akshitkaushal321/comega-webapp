import { NextResponse } from "next/server";
import { cpie } from "@/lib/cpie";
import { loadComegaEvents } from "@/lib/cpie/event-store";
import { aggregateDashboardData } from "@/lib/services/dashboard-aggregation";
import { authorizeApiRequest, createUserSupabaseClient } from "@/lib/api-auth";
import type { CpieUserContext } from "@/types/backend";
import type { AssessmentAttempt, ConfidenceLevel } from "@/types/assessment";
import { randomUUID } from "node:crypto";

interface QuizAttemptRow {
  id: string;
  assessment_id: string | null;
  subject_id: string | null;
  score: number | null;
  total_questions: number | null;
  completed_at: string | null;
  metadata: Record<string, unknown> | null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asTopicAccuracy(value: unknown): Record<string, number> {
  const record = asRecord(value);
  const result: Record<string, number> = {};
  for (const [key, raw] of Object.entries(record)) {
    if (typeof raw === "number" && Number.isFinite(raw)) result[key] = raw;
  }
  return result;
}

/**
 * Map a stored `quiz_attempts` row to the shape the dashboard aggregator reads.
 * Only verified columns are used; anything missing stays undefined so the
 * aggregation can fall back to assessment events instead of inventing values.
 */
function rowToAttempt(row: QuizAttemptRow, subjectTitles: Map<string, string>): AssessmentAttempt | null {
  if (!row.completed_at || typeof row.score !== "number" || !Number.isFinite(row.score)) return null;
  const metadata = asRecord(row.metadata);
  const subjectId = row.subject_id && row.subject_id !== "general" ? row.subject_id : undefined;
  const subjectTitle =
    typeof metadata.subjectTitle === "string" && metadata.subjectTitle.trim()
      ? metadata.subjectTitle.trim()
      : subjectId
        ? subjectTitles.get(subjectId)
        : undefined;

  return {
    id: typeof metadata.localAttemptId === "string" ? metadata.localAttemptId : row.id,
    assessmentId: row.assessment_id ?? "",
    userId: "",
    responses: {},
    confidences: asRecord(metadata.confidences) as Record<string, ConfidenceLevel>,
    score: row.score,
    total: typeof row.total_questions === "number" ? row.total_questions : 0,
    weakTopics: asStringArray(metadata.weakTopics),
    feedbackSummary: typeof metadata.feedbackSummary === "string" ? metadata.feedbackSummary : "",
    completedAt: row.completed_at,
    topicAccuracy: asTopicAccuracy(metadata.topicAccuracy),
    ...(subjectId ? { subjectId } : {}),
    ...(subjectTitle ? { subjectTitle } : {}),
    ...(typeof metadata.timeSpentSeconds === "number" ? { timeSpentSeconds: metadata.timeSpentSeconds } : {}),
  };
}

export async function GET(request: Request) {
  const auth = await authorizeApiRequest(request, { scope: "dashboard", limit: 120 });
  if (!auth.ok) return auth.response;
  if (!auth.userId || !auth.accessToken) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  // User-scoped client: every read is evaluated under the caller's JWT/RLS.
  const client = createUserSupabaseClient(auth.accessToken);
  if (!client) return NextResponse.json({ error: "Dashboard data is temporarily unavailable" }, { status: 503 });

  const [subjectsResult, docsResult, eventsResult, sessionsResult, attemptsResult] = await Promise.all([
    client.from("subjects").select("id,title,color").eq("user_id", auth.userId),
    client.from("study_documents").select("subject_id").eq("user_id", auth.userId).limit(5000),
    loadComegaEvents(client, auth.userId, 200),
    client
      .from("study_sessions")
      .select("subject_id,started_at,last_active_at,active_seconds,status")
      .eq("user_id", auth.userId)
      .gte("started_at", new Date(Date.now() - 365 * 86400000).toISOString()),
    // Attempts are best-effort: a missing table/column must never blank the
    // whole dashboard, so this read is resolved separately below.
    client
      .from("quiz_attempts")
      .select("id,assessment_id,subject_id,score,total_questions,completed_at,metadata")
      .eq("user_id", auth.userId)
      .order("completed_at", { ascending: false })
      .limit(200),
  ]);
  // Per-source degradation: a missing/unavailable table (e.g. migrations not
  // yet applied to this project) must never blank the whole dashboard.
  // Each source logs once per request and falls back to empty, so the
  // dashboard always renders with whatever data IS available.
  if (subjectsResult.error) console.warn("Dashboard subjects read failed:", subjectsResult.error.message);
  if (docsResult.error) console.warn("Dashboard documents read failed:", docsResult.error.message);
  if (!eventsResult.ok) console.warn("Dashboard events read failed:", eventsResult.error);
  if (sessionsResult.error) console.warn("Dashboard sessions read failed:", sessionsResult.error.message);
  const subjectRows = subjectsResult.error ? [] : subjectsResult.data || [];

  const context: CpieUserContext = { userId: auth.userId, requestId: randomUUID(), section: "dashboard" };

  // `orchestrate` is read-only without an event, and returns the same
  // data-derived decisions the tutor/assessment sections act on. That keeps
  // "recommended next actions" real instead of permanently empty.
  const [contextResult, orchestration] = await Promise.all([
    cpie.getContext(context, { section: "dashboard" }),
    cpie.orchestrate({ context, query: { section: "dashboard" } }),
  ]);

  if (attemptsResult.error) {
    console.warn("Dashboard quiz_attempts read failed:", attemptsResult.error.message);
  }
  const subjectTitles = new Map(subjectRows.map((subject) => [subject.id, subject.title]));
  const attempts = attemptsResult.error
    ? []
    : ((attemptsResult.data || []) as QuizAttemptRow[])
        .map((row) => rowToAttempt(row, subjectTitles))
        .filter((attempt): attempt is AssessmentAttempt => attempt !== null);

  const persistedEvents = eventsResult.ok ? eventsResult.events : [];
  const cpieEvents = contextResult?.ok ? contextResult.data.recentEvents : [];
  const unique = new Map([...persistedEvents, ...cpieEvents].map((event) => [`${event.userId}:${event.idempotencyKey}`, event]));
  const summary = aggregateDashboardData({
    userId: auth.userId,
    events: [...unique.values()],
    sessions: (sessionsResult.data || []).map((session) => ({
      subjectId: session.subject_id,
      startedAt: session.started_at,
      lastActiveAt: session.last_active_at ?? undefined,
      activeSeconds: session.active_seconds,
      status: session.status,
    })),
    subjects: subjectRows,
    documentCount: docsResult.error ? 0 : docsResult.data?.length || 0,
    documentsBySubject: docsResult.error
      ? undefined
      : (docsResult.data || []).reduce<Record<string, number>>((acc, row) => {
          if (row.subject_id) acc[row.subject_id] = (acc[row.subject_id] ?? 0) + 1;
          return acc;
        }, {}),
    attempts,
    decisions: orchestration.ok ? orchestration.data.decisions : [],
  });
  return NextResponse.json({ summary });
}
