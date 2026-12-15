import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createUserSupabaseClient, isSupabaseConfiguredOnServer } from "./server-supabase.ts";

export { createUserSupabaseClient } from "./server-supabase.ts";

/**
 * Server-side API authorization for the Comega intelligence backend.
 *
 * Every route under `src/app/api` that spends money (LLM, TTS, STT, web
 * research, Judge0) must call this helper before touching its providers.
 *
 * Behaviour:
 * - Supabase configured: a valid `Authorization: Bearer <jwt>` is required.
 * - Supabase not configured (local/offline development): the request is
 *   allowed but still rate limited by client IP so local builds keep working.
 *
 * The rate limiter is intentionally in-process. It protects a single
 * server instance from runaway loops and accidental double-submits; a
 * multi-instance deployment should also enforce limits at the edge/CDN.
 */

export type ApiAuthorization =
  | { ok: true; userId: string | null; accessToken: string | null }
  | { ok: false; response: NextResponse };

export interface AuthorizeOptions {
  /** Stable limiter bucket name, e.g. "voice-speak". */
  scope: string;
  /** Maximum requests allowed per window. Omit to skip route-level limiting. */
  limit?: number;
  /** Window length in milliseconds (default 60s). */
  windowMs?: number;
}

interface WindowRecord {
  count: number;
  resetAt: number;
}

const windows = new Map<string, WindowRecord>();

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function consumeRateLimit(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const existing = windows.get(key);
  if (!existing || existing.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }
  if (existing.count >= limit) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true, retryAfter: 0 };
}

function supabaseConfig(): { url: string; key: string } | null {
  if (!isSupabaseConfiguredOnServer()) return null;
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL as string,
    key: (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) as string,
  };
}

/**
 * Authenticate (when configured) and rate limit an API request.
 */
export async function authorizeApiRequest(
  request: Request,
  options: AuthorizeOptions
): Promise<ApiAuthorization> {
  const config = supabaseConfig();
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];

  let userId: string | null = null;
  let accessToken: string | null = null;

  if (config) {
    if (!bearer) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
      };
    }
    const supabase = createClient(config.url, config.key, {
      auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${bearer}` } },
    });
    const { data, error } = await supabase.auth.getUser(bearer);
    if (error || !data.user) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Invalid or expired session." }, { status: 401 }),
      };
    }
    userId = data.user.id;
    accessToken = bearer;
  }

  if (options.limit && options.limit > 0) {
    const windowMs = options.windowMs ?? 60_000;
    const identity = userId ? `user:${userId}` : `ip:${getClientIp(request)}`;
    const { allowed, retryAfter } = consumeRateLimit(
      `${options.scope}:${identity}`,
      options.limit,
      windowMs
    );
    if (!allowed) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Rate limit exceeded. Please wait a moment and try again." },
          { status: 429, headers: { "Retry-After": String(retryAfter) } }
        ),
      };
    }
  }

  return { ok: true, userId, accessToken };
}
