import { NextResponse } from "next/server";
import { cpie } from "@/lib/cpie";
import { loadComegaEvents } from "@/lib/cpie/event-store";
import { aggregateDashboardData } from "@/lib/services/dashboard-aggregation";
import { authorizeApiRequest, createUserSupabaseClient } from "@/lib/api-auth";
import type { CpieUserContext } from "@/types/backend";
import { randomUUID } from "node:crypto";

export async function GET(request: Request) {
  const auth = await authorizeApiRequest(request, { scope: "dashboard", limit: 120 });
  if (!auth.ok) return auth.response;
  if (!auth.userId || !auth.accessToken) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  // User-scoped client: every read is evaluated under the caller's JWT/RLS.
  const client = createUserSupabaseClient(auth.accessToken);
  if (!client) return NextResponse.json({ error: "Dashboard data is temporarily unavailable" }, { status: 503 });

  const [subjectsResult, docsResult, eventsResult, sessionsResult] = await Promise.all([
    client.from("subjects").select("id,title,color").eq("user_id", auth.userId),
    client.from("study_documents").select("id", { count: "exact", head: true }).eq("user_id", auth.userId),
    loadComegaEvents(client, auth.userId, 200),
    client.from("study_sessions").select("subject_id,started_at,active_seconds,status").eq("user_id", auth.userId).gte("started_at", new Date(Date.now() - 365 * 86400000).toISOString()),
  ]);
  if (subjectsResult.error || docsResult.error || !eventsResult.ok || sessionsResult.error) {
    return NextResponse.json({ error: "Dashboard data is temporarily unavailable" }, { status: 503 });
  }

  const context: CpieUserContext = { userId: auth.userId, requestId: randomUUID(), section: "dashboard" };
  const cpieResult = await cpie.getContext(context, { section: "dashboard" });
  const persistedEvents = eventsResult.events;
  const cpieEvents = cpieResult?.ok ? cpieResult.data.recentEvents : [];
  const unique = new Map([...persistedEvents, ...cpieEvents].map((event) => [`${event.userId}:${event.idempotencyKey}`, event]));
  const summary = aggregateDashboardData({
    userId: auth.userId,
    events: [...unique.values()],
    sessions: (sessionsResult.data || []).map((session) => ({ subjectId: session.subject_id, startedAt: session.started_at, activeSeconds: session.active_seconds, status: session.status })),
    subjects: subjectsResult.data || [],
    documentCount: docsResult.count || 0,
  });
  return NextResponse.json({ summary });
}
