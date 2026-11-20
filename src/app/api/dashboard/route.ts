import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { cpie } from "@/lib/cpie";
import { aggregateDashboardData } from "@/lib/services/dashboard-aggregation";
import type { ComegaEvent, CpieUserContext } from "@/types/backend";
import { randomUUID } from "node:crypto";

export async function GET(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !process.env.NEXT_PUBLIC_SUPABASE_URL) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const [subjectsResult, docsResult, eventsResult, sessionsResult] = await Promise.all([
    client.from("subjects").select("id,title,color").eq("user_id", user.id),
    client.from("study_documents").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    client.from("intelligence_events").select("id,user_id,event_type,subject_id,resource_id,occurred_at,idempotency_key,metadata").eq("user_id", user.id).order("occurred_at", { ascending: false }).limit(200),
    client.from("study_sessions").select("subject_id,started_at,active_seconds,status").eq("user_id", user.id).gte("started_at", new Date(Date.now() - 365 * 86400000).toISOString()),
  ]);
  if (subjectsResult.error || docsResult.error || eventsResult.error || sessionsResult.error) return NextResponse.json({ error: "Dashboard data is temporarily unavailable" }, { status: 503 });
  const context: CpieUserContext = { userId: user.id, requestId: randomUUID(), section: "dashboard" };
  const cpieResult = await cpie.getContext(context, { section: "dashboard" });
  const persistedEvents: ComegaEvent[] = (eventsResult.data || []).map((event) => ({ id: event.id, userId: event.user_id, section: event.event_type === "topic_studied" ? "ai_tutor" : "subject_library", type: event.event_type, subjectId: event.subject_id, resourceId: event.resource_id, occurredAt: event.occurred_at, idempotencyKey: event.idempotency_key, metadata: event.metadata }));
  const cpieEvents = cpieResult?.ok ? cpieResult.data.recentEvents : [];
  const unique = new Map([...persistedEvents, ...cpieEvents].map((event) => [`${event.userId}:${event.idempotencyKey}`, event]));
  const summary = aggregateDashboardData({ userId: user.id, events: [...unique.values()], sessions: (sessionsResult.data || []).map((session) => ({ subjectId: session.subject_id, startedAt: session.started_at, activeSeconds: session.active_seconds, status: session.status })), subjects: subjectsResult.data || [], documentCount: docsResult.count || 0 });
  return NextResponse.json({ summary });
}
