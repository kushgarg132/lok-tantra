"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { AuthUser, AuthUserResponse } from "@/types/auth";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

type AuthContextValue = {
  user:    AuthUser | null;
  status:  AuthStatus;
  /** Re-reads the session from the backend (after sign-in). */
  refresh: () => Promise<AuthUser | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

// The session is the backend's httpOnly lt_session cookie; the UI only asks /api/auth/me who it is.
export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser]     = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");

  // Each refresh/signOut takes a number; only the latest one may set the state, so a slow
  // /me that started before a sign-in or sign-out cannot overwrite the newer answer.
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
      // A 429 or 5xx says nothing about the session: keep what we have.
      if (!res.ok) {
        if (mine === seq.current) setStatus((s) => (s === "loading" ? "unauthenticated" : s));
        return null;
      }
      const data: AuthUserResponse = await res.json();
      if (mine === seq.current) {
        setUser(data.user);
        setStatus(data.user ? "authenticated" : "unauthenticated");
      }
      return data.user;
    } catch {
      if (mine === seq.current) setStatus((s) => (s === "loading" ? "unauthenticated" : s));
      return null;
    }
  }, []);

  const signOut = useCallback(async () => {
    const mine = ++seq.current;
    const res = await fetch("/api/auth/logout", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}",
    }).catch(() => null);
    if (res?.ok) {
      if (mine === seq.current) { setUser(null); setStatus("unauthenticated"); }
    } else {
      // The cookie may still be valid (shared device): show the real state, not a fake sign-out.
      await refresh();
    }
  }, [refresh]);

  useEffect(() => { void refresh(); }, [refresh]);

  const value = useMemo(() => ({ user, status, refresh, signOut }), [user, status, refresh, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
