import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { cpie } from "@/lib/cpie";
import type { ComegaEvent, CpieUserContext } from "@/types/backend";

const Schema = z.object({
  type: z.enum(["subject_created", "file_uploaded", "note_saved", "pdf_saved", "document_updated", "note_created", "resource_changed"]),
  subjectId: z.string().min(1).max(200), resourceId: z.string().min(1).max(200),
  idempotencyKey: z.string().min(1).max(256),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !process.env.NEXT_PUBLIC_SUPABASE_URL) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  try {
    const parsed = Schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid event payload" }, { status: 400 });
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
      { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error } = await client.auth.getUser(token);
    if (error || !user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });

    // Validate ownership when a persisted subject exists; don't trust IDs from the browser.
    const { data: subject, error: subjectError } = await client.from("subjects").select("id")
      .eq("id", parsed.data.subjectId).eq("user_id", user.id).maybeSingle();
    if (subjectError) return NextResponse.json({ error: "Could not validate subject" }, { status: 503 });
    // Local starter-data subjects are supported in Phase 1. A database row owned by a different user is rejected.
    const { data: anyOwnerSubject } = await client.from("subjects").select("id").eq("id", parsed.data.subjectId).maybeSingle();
    if (anyOwnerSubject && !subject) return NextResponse.json({ error: "Subject not found" }, { status: 404 });
    const subjectId = subject?.id ?? parsed.data.subjectId;
    const context: CpieUserContext = { userId: user.id, requestId: randomUUID(), section: "subject_library", subjectId };
    const event: ComegaEvent = { ...parsed.data, subjectId, id: randomUUID(), userId: user.id, section: "subject_library", occurredAt: new Date().toISOString() };
    const result = await cpie.orchestrate({ context, event });
    if (!result.ok) return NextResponse.json({ error: result.error.message }, { status: 400 });
    return NextResponse.json({ accepted: true, signals: result.data.interpreted.signals.length });
  } catch {
    return NextResponse.json({ error: "Could not process Library event" }, { status: 500 });
  }
}
