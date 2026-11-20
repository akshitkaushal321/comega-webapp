"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/auth/auth-provider";

export default function ResetPasswordPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setDone(true);
      router.replace("/tutor");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#07060B] text-white flex items-center justify-center px-5">
      <div className="w-full max-w-[400px] rounded-[16px] border border-white/10 bg-[#151421]/80 p-6 backdrop-blur-md">
        <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Set a new password</h1>
        <p className="mt-1.5 text-[13px] text-gray-400">
          Choose a new password for your Comega account.
        </p>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-[10px] border border-red-500/20 bg-red-500/10 p-3 text-[13px] text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {done && (
          <div className="mt-4 flex items-start gap-2 rounded-[10px] border border-emerald-500/20 bg-emerald-500/10 p-3 text-[13px] text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Password updated. Redirecting…</span>
          </div>
        )}

        {!authLoading && !user ? (
          <div className="mt-6 space-y-4">
            <p className="text-[13px] text-gray-400">
              Open the password reset link from your email to continue.
            </p>
            <Link href="/login" className="text-[13px] font-medium text-[#8DBBFF] hover:text-white">
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-3">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password"
              aria-label="New password"
              className="h-11 w-full rounded-[10px] border border-white/12 bg-white/[0.04] px-3 text-[14px] text-white placeholder:text-gray-500 focus:border-[#579BFF] focus:outline-none"
            />
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Confirm new password"
              aria-label="Confirm new password"
              className="h-11 w-full rounded-[10px] border border-white/12 bg-white/[0.04] px-3 text-[14px] text-white placeholder:text-gray-500 focus:border-[#579BFF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-white text-[#121212] text-[14px] font-medium transition-transform active:scale-[0.99] disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Update password
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
