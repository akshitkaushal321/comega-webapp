"use client";

import { isSupabaseConfigured, supabase } from "./supabase.ts";

/**
 * Client-side helper that attaches the signed-in user's Supabase access token
 * to API requests. Routes that spend money require this bearer token.
 *
 * When Supabase is not configured (offline/local dev) the returned headers are
 * empty and the server falls back to IP rate limiting.
 */
export async function getApiAuthHeaders(extra?: HeadersInit): Promise<Headers> {
  const headers = new Headers(extra ?? {});
  if (!isSupabaseConfigured()) return headers;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.set("Authorization", `Bearer ${token}`);
  } catch {
    // A missing session leaves the request unauthenticated; the server returns
    // a clear 401 instead of silently degrading.
  }
  return headers;
}
