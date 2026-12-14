import { NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { cpie } from "@/lib/cpie";
import { persistComegaEvent } from "@/lib/cpie/event-store";
import { authorizeApiRequest, createUserSupabaseClient } from "@/lib/api-auth";
import type { ComegaEvent, CpieUserContext } from "@/types/backend";

const Schema = z.object({
  type: z.enum(["assessment_created", "assessment_started", "assessment_completed"]),
  subjectId: z.string().min(1).max(200), assessmentId: z.string().min(1).max(200),
  attemptId: z.string().max(200).optional(), idempotencyKey: z.string().min(1).max(256),
  metadata: z.record(z.string(), z.union([
    z.string(), z.number(), z.boolean(), z.null(), z.array(z.string()),
    z.record(z.string(), z.number().finite().min(0).max(100)),
  ])).optional(),
});

export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request, { scope: "cpie-assessment-events", limit: 60 });
  if (!auth.ok) return auth.response;
  if (!auth.userId || !auth.accessToken) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }
  const client = createUserSupabaseClient(auth.accessToken);
  if (!client) return NextResponse.json({ error: "CPIE storage is not configured" }, { status: 503 });

  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid event payload" }, { status: 400 });

  // Validate ownership when a persisted subject exists; don't trust IDs from
  // the browser. Local starter-data subjects are supported. A database row
  // owned by a different user is rejected.
  const { data: subject, error: subjectError } = await client.from("subjects").select("id")
    .eq("id", parsed.data.subjectId).eq("user_id", auth.userId).maybeSingle();
  if (subjectError) return NextResponse.json({ error: "Could not validate subject" }, { status: 503 });
  const { data: anyOwnerSubject } = await client.from("subjects").select("id").eq("id", parsed.data.subjectId).maybeSingle();
  if (anyOwnerSubject && !subject) return NextResponse.json({ error: "Subject not found" }, { status: 404 });

  const context: CpieUserContext = { userId: auth.userId, requestId: randomUUID(), section: "skill_assessment", subjectId: parsed.data.subjectId };
  const event: ComegaEvent = {
    id: randomUUID(), userId: auth.userId, section: "skill_assessment", type: parsed.data.type,
    subjectId: parsed.data.subjectId, resourceId: parsed.data.attemptId ?? parsed.data.assessmentId,
    occurredAt: new Date().toISOString(), idempotencyKey: parsed.data.idempotencyKey,
    metadata: { ...parsed.data.metadata, assessmentId: parsed.data.assessmentId },
  };

  const result = await cpie.orchestrate({ context, event });
  if (!result.ok) return NextResponse.json({ error: result.error.message }, { status: 400 });

  const persisted = await persistComegaEvent(client, event);
  return NextResponse.json({
    accepted: true,
    persisted: persisted.ok,
    signals: result.data.interpreted.signals,
    decisions: result.data.decisions,
  });
}
