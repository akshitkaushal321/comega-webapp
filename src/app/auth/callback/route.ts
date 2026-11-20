import { NextResponse } from "next/server";
import { getServerSupabaseClient } from "@/lib/supabase-server";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = requestUrl.searchParams.get("next") || "/tutor";

  if (code) {
    try {
      const supabase = await getServerSupabaseClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) console.error("Error exchanging code for session:", error.message);
    } catch (err) {
      console.error("Auth callback failed:", err);
    }
  }

  // Only allow redirects back to this app after sign-in.
  let redirectUrl = new URL("/tutor", requestUrl.origin);
  try {
    const candidate = new URL(next, requestUrl.origin);
    if (candidate.origin === requestUrl.origin) redirectUrl = candidate;
  } catch {
    // Keep the safe default for malformed redirect destinations.
  }

  return NextResponse.redirect(redirectUrl);
}
