/**
 * SISM · Server-side study tools
 *
 * The generation model is never trusted to be the only "actor": after a turn
 * finishes, the orchestrator executes real tools against durable storage.
 *
 * This is deliberately deterministic. The model can describe a note; only this
 * module decides whether a note actually exists in `study_notes` afterwards.
 * It is not provider-native function calling (the gateway streams plain text);
 * it is an execution layer whose effects can be verified in the database.
 */

import type { GeneratedResource } from "@/types";
import type { ComegaEvent } from "@/types/backend";
import { createUserSupabaseClient } from "../server-supabase.ts";
import { persistComegaEvent } from "../cpie/event-store.ts";

export type SismToolName = "save_study_note";

export interface SismToolContext {
  userId?: string;
  accessToken?: string;
  conversationId: string;
  subjectId?: string;
}

export interface SismToolExecution {
  tool: SismToolName;
  resourceId: string;
  ok: boolean;
  reason?: string;
}

export interface SismToolResult {
  resources: GeneratedResource[];
  executions: SismToolExecution[];
}

/** Subject ids that are not rows in `public.subjects`. */
function isPersistableSubject(subjectId?: string): boolean {
  return Boolean(subjectId && subjectId !== "general" && subjectId !== "chat-only");
}

export async function executeStudyTools(
  resources: GeneratedResource[] | undefined,
  context: SismToolContext
): Promise<SismToolResult> {
  if (!resources?.length) return { resources: resources ?? [], executions: [] };

  const client =
    context.userId && context.accessToken
      ? createUserSupabaseClient(context.accessToken)
      : null;
  const executions: SismToolExecution[] = [];
  const updated: GeneratedResource[] = [];

  for (const resource of resources) {
    if (resource.type !== "note") {
      updated.push(resource);
      continue;
    }

    if (!client || !context.userId) {
      executions.push({
        tool: "save_study_note",
        resourceId: resource.id,
        ok: false,
        reason: "not_authenticated",
      });
      updated.push({ ...resource, persisted: false });
      continue;
    }

    if (!isPersistableSubject(context.subjectId ?? resource.subjectId)) {
      executions.push({
        tool: "save_study_note",
        resourceId: resource.id,
        ok: false,
        reason: "no_persistable_subject",
      });
      updated.push({ ...resource, persisted: false });
      continue;
    }

    const subjectId = context.subjectId ?? resource.subjectId;
    const { error } = await client.from("study_notes").upsert(
      {
        id: resource.id,
        user_id: context.userId,
        subject_id: subjectId,
        title: resource.title.slice(0, 200),
        content: resource.content,
        type: "note",
        source_message_id: context.conversationId,
        created_at: resource.createdAt,
      },
      { onConflict: "id" }
    );

    if (error) {
      console.error("[sism-tools] save_study_note failed:", error.message);
      executions.push({
        tool: "save_study_note",
        resourceId: resource.id,
        ok: false,
        reason: "database_error",
      });
      updated.push({ ...resource, persisted: false });
      continue;
    }

    const event: ComegaEvent = {
      id: crypto.randomUUID(),
      userId: context.userId,
      section: "subject_library",
      type: "note_created",
      subjectId,
      resourceId: resource.id,
      occurredAt: new Date().toISOString(),
      idempotencyKey: `note:${resource.id}`,
      metadata: {
        title: resource.title.slice(0, 200),
        conversationId: context.conversationId,
      },
    };
    const persisted = await persistComegaEvent(client, event);
    executions.push({
      tool: "save_study_note",
      resourceId: resource.id,
      ok: true,
      reason: persisted.ok ? undefined : "event_not_persisted",
    });
    updated.push({ ...resource, persisted: true });
  }

  return { resources: updated, executions };
}
