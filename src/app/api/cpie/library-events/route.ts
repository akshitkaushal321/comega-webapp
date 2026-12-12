import { NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { cpie } from "@/lib/cpie";
import { persistComegaEvent } from "@/lib/cpie/event-store";
import { authorizeApiRequest, createUserSupabaseClient } from "@/lib/api-auth";
import type { ComegaEvent, CpieUserContext } from "@/types/backend";

const Schema = z.object({
  type: z.enum(["subject_created", "file_uploaded", "note_saved", "pdf_saved", "document_updated", "note_created", "resource_changed"]),
  subjectId: z.string().min(1).max(200), resourceId: z.string().min(1).max(200),
  idempotencyKey: z.string().min(1).max(256),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});

export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request, { scope: "cpie-library-events", limit: 120 });
  if (!auth.ok) return auth.response;
  if (!auth.userId || !auth.accessToken) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }
  const client = createUserSupabaseClient(auth.accessToken);
  if (!client) return NextResponse.json({ error: "CPIE storage is not configured" }, { status: 503 });

  try {
    const parsed = Schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid event payload" }, { status: 400 });

    // Validate ownership when a persisted subject exists; don't trust IDs from the browser.
    const { data: subject, error: subjectError } = await client.from("subjects").select("id")
      .eq("id", parsed.data.subjectId).eq("user_id", auth.userId).maybeSingle();
    if (subjectError) return NextResponse.json({ error: "Could not validate subject" }, { status: 503 });
    // Local starter-data subjects are supported. A database row owned by a different user is rejected.
    const { data: anyOwnerSubject } = await client.from("subjects").select("id").eq("id", parsed.data.subjectId).maybeSingle();
    if (anyOwnerSubject && !subject) return NextResponse.json({ error: "Subject not found" }, { status: 404 });
    const subjectId = subject?.id ?? parsed.data.subjectId;
    const context: CpieUserContext = { userId: auth.userId, requestId: randomUUID(), section: "subject_library", subjectId };
    const event: ComegaEvent = { ...parsed.data, subjectId, id: randomUUID(), userId: auth.userId, section: "subject_library", occurredAt: new Date().toISOString() };
    const result = await cpie.orchestrate({ context, event });
    if (!result.ok) return NextResponse.json({ error: result.error.message }, { status: 400 });

    const persisted = await persistComegaEvent(client, event);
    return NextResponse.json({ accepted: true, persisted: persisted.ok, signals: result.data.interpreted.signals.length });
  } catch {
    return NextResponse.json({ error: "Could not process Library event" }, { status: 500 });
  }
}
