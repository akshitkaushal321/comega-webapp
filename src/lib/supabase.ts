import { createBrowserClient } from "@supabase/ssr";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "placeholder-anon-key";

export const isSupabaseConfigured = (): boolean => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  return Boolean(
    url &&
    !url.includes("placeholder") &&
    anonKey &&
    !anonKey.includes("placeholder")
  );
};

let remoteUserId: string | null = null;

/** Called by AuthProvider whenever the session changes. */
export function setRemoteUser(userId: string | null): void {
  remoteUserId = userId;
}

export function hasRemoteUser(): boolean {
  return Boolean(remoteUserId);
}

export function getRemoteUserId(): string | null {
  return remoteUserId;
}

/** True only when Supabase is configured AND a user is actually signed in. */
export function isRemoteEnabled(): boolean {
  return isSupabaseConfigured() && Boolean(remoteUserId);
}

export const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
