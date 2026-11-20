import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { z } from "zod";

const HEARTBEAT_MAX_SECONDS = 15;

const RequestSchema = z
  .object({
    action: z.enum(["start", "heartbeat", "pause", "complete"]),
    sessionId: z.string().uuid(),
    trackerId: z.string().uuid(),
    section: z.enum(["ai_tutor", "subject_library", "skill_assessments"]).optional(),
    subjectId: z.string().max(128).nullable().optional(),
    heartbeatId: z.string().uuid().optional(),
    activeFrom: z.string().optional(),
    activeUntil: z.string().optional(),
    activeSeconds: z.number().int().min(1).max(HEARTBEAT_MAX_SECONDS).optional(),
  })
  .superRefine((input, context) => {
    if (input.action === "start" && !input.section) {
      context.addIssue({ code: "custom", message: "Section is required to start a session", path: ["section"] });
    }
    if (
      input.action === "heartbeat" &&
      (!input.heartbeatId || !input.activeFrom || !input.activeUntil || !input.activeSeconds)
    ) {
      context.addIssue({ code: "custom", message: "Heartbeat ID, interval and active seconds are required", path: ["heartbeatId"] });
    }
    if (
      input.action === "heartbeat" &&
      [input.activeFrom, input.activeUntil].some((value) => value && !Number.isFinite(Date.parse(value)))
    ) {
      context.addIssue({ code: "custom", message: "Heartbeat interval timestamps are invalid", path: ["activeFrom"] });
    }
  });

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return jsonError("Study session storage is not configured", 503);
  }

  const authorization = request.headers.get("authorization");
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonError("Authentication required", 401);

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
    global: {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  });

  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) return jsonError("Invalid or expired session", 401);

  let payload: z.infer<typeof RequestSchema>;
  try {
    const parsed = RequestSchema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid study session request", 400);
    payload = parsed.data;
  } catch {
    return jsonError("Invalid JSON request", 400);
  }

  let rpcName: string;
  let rpcArgs: Record<string, string | number | null>;

  switch (payload.action) {
    case "start":
      rpcName = "begin_study_session";
      rpcArgs = {
        p_session_id: payload.sessionId,
        p_tracker_id: payload.trackerId,
        p_section: payload.section!,
        p_subject_id: payload.subjectId ?? null,
      };
      break;
    case "heartbeat":
      rpcName = "record_study_session_heartbeat";
      rpcArgs = {
        p_session_id: payload.sessionId,
        p_tracker_id: payload.trackerId,
        p_heartbeat_id: payload.heartbeatId!,
        p_active_from: new Date(payload.activeFrom!).toISOString(),
        p_active_until: new Date(payload.activeUntil!).toISOString(),
        p_active_seconds: payload.activeSeconds!,
      };
      break;
    case "pause":
      rpcName = "pause_study_session";
      rpcArgs = {
        p_session_id: payload.sessionId,
        p_tracker_id: payload.trackerId,
      };
      break;
    case "complete":
      rpcName = "complete_study_session";
      rpcArgs = {
        p_session_id: payload.sessionId,
        p_tracker_id: payload.trackerId,
      };
      break;
  }

  const { data, error } = await supabase.rpc(rpcName, rpcArgs);
  if (error) {
    if (error.code === "55P03" || error.code === "23505") {
      return jsonError("Another tab currently owns the active study session", 409);
    }
    if (error.code === "42501") return jsonError("Study session is not owned by this tracker", 403);
    console.warn("Study session operation failed:", error.message);
    return jsonError("Could not update the study session", 500);
  }

  if (payload.action === "start") {
    return NextResponse.json({ sessionId: data });
  }

  if (payload.action === "heartbeat") {
    if (data === "busy") {
      return jsonError("Another tab currently owns the active study session", 409);
    }
    if (data === "inactive") {
      return jsonError("Study session is no longer owned by this tracker", 410);
    }
    return NextResponse.json({
      accepted: data === "accepted",
      duplicate: data === "duplicate",
    });
  }

  return NextResponse.json({ accepted: data === true });
}
