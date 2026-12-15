"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { supabase, isSupabaseConfigured, setRemoteUser } from "@/lib/supabase";
import { syncRemoteLibrary } from "@/lib/subject-store";
import {
  clearLocalLearningData,
  discardGuestSession,
  hasActiveGuestSession,
  startGuestSessionIfNeeded,
} from "@/lib/guest-session";
import type { Session, User } from "@supabase/supabase-js";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  isConfigured: false,
  signOut: async () => {},
  refreshSession: async () => {},
});

/** Never let a dead/unreachable Supabase host leave the app stuck loading. */
function withTimeout<T>(promise: Promise<T>, ms = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Auth check timed out")), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const configured = isSupabaseConfigured();
  const [loading, setLoading] = useState<boolean>(() => configured);

  const refreshSession = useCallback(async () => {
    if (!configured) {
      return;
    }
    try {
      const { data, error } = await withTimeout(supabase.auth.getSession());
      if (!error && data.session) {
        setSession(data.session);
        setUser(data.session.user);
      } else {
        setSession(null);
        setUser(null);
      }
    } catch (err) {
      console.warn("Auth initialization warning:", err);
      setSession(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [configured]);

  // Guest/account data boundary (runs before the library sync below):
  // - signed-in: guest data is discarded (never merged); an account switch
  //   also wipes the previous account's local leftovers before server sync.
  // - guest/signed-out: fresh session-only box per browser session; after a
  //   sign-out the previous account's local caches are wiped first.
  const previousUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;
    const currentUserId = user?.id ?? null;
    const previousUserId = previousUserIdRef.current;

    if (currentUserId) {
      if (hasActiveGuestSession()) {
        discardGuestSession();
      } else if (previousUserId && previousUserId !== currentUserId) {
        clearLocalLearningData();
      }
    } else {
      if (previousUserId) clearLocalLearningData();
      startGuestSessionIfNeeded();
    }
    previousUserIdRef.current = currentUserId;
  }, [loading, user?.id]);

  useEffect(() => {
    setRemoteUser(user?.id ?? null);
    if (user?.id) void syncRemoteLibrary(user.id).catch((err) => console.warn("Library sync failed:", err));
  }, [user?.id]);

  useEffect(() => {
    let mounted = true;

    if (!configured) {
      return;
    }

    withTimeout(supabase.auth.getSession())
      .then(({ data, error }) => {
        if (!mounted) return;
        if (!error && data.session) {
          setSession(data.session);
          setUser(data.session.user);
        }
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!mounted) return;
      setSession(newSession);
      setUser(newSession?.user ?? null);
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [configured]);

  const signOut = useCallback(async () => {
    if (configured) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setUser(null);
  }, [configured]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isConfigured: configured,
        signOut,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
