import { createClient } from "@supabase/supabase-js";

/**
 * Supabase client construction shared by API auth and server services.
 *
 * Kept free of Next.js imports so server-side services that are unit tested
 * under plain Node can depend on it without pulling in the Next runtime.
 */

function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return { url, key };
}

/** True when this process has enough configuration to talk to Supabase. */
export function isSupabaseConfiguredOnServer(): boolean {
  return supabaseConfig() !== null;
}

/**
 * Create a Supabase client that acts as the authenticated user so RLS and the
 * storage policies apply to every read and write.
 */
export function createUserSupabaseClient(accessToken: string) {
  const config = supabaseConfig();
  if (!config) return null;
  return createClient(config.url, config.key, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
