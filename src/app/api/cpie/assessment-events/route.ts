import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { cpie } from "@/lib/cpie";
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
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !process.env.NEXT_PUBLIC_SUPABASE_URL) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid event payload" }, { status: 400 });
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
    { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });

  const context: CpieUserContext = { userId: user.id, requestId: randomUUID(), section: "skill_assessment", subjectId: parsed.data.subjectId };
  const event: ComegaEvent = {
    id: randomUUID(), userId: user.id, section: "skill_assessment", type: parsed.data.type,
    subjectId: parsed.data.subjectId, resourceId: parsed.data.attemptId ?? parsed.data.assessmentId,
    occurredAt: new Date().toISOString(), idempotencyKey: parsed.data.idempotencyKey,
    metadata: { ...parsed.data.metadata, assessmentId: parsed.data.assessmentId },
  };
  const result = await cpie.orchestrate({ context, event });
  if (!result.ok) return NextResponse.json({ error: result.error.message }, { status: 400 });
  return NextResponse.json({ accepted: true, signals: result.data.interpreted.signals, decisions: result.data.decisions });
}
