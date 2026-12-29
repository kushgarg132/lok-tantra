"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useTheme } from "@/components/providers/ThemeProvider";
import { t } from "@/lib/i18n";
import { useAuth } from "@/components/auth/AuthProvider";
import { afterSignIn } from "@/lib/auth/callback";
import { SignInPanel } from "./SignInPanel";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";

// Minimal typing of Google Identity Services (https://accounts.google.com/gsi/client).
type GoogleId = {
  initialize: (opts: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: "popup" }) => void;
  renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
};
declare global {
  interface Window { google?: { accounts: { id: GoogleId } } }
}

type PostResult = { ok: boolean; status: number; data: { error?: string; message?: string } };

/** POSTs JSON; a network failure comes back as status 0 with an error message instead of throwing. */
async function postJson(url: string, body: unknown): Promise<PostResult> {
  try {
    const res = await fetch(url, {
      method:      "POST",
      headers:     { "content-type": "application/json" },
      credentials: "same-origin",
      body:        JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: t("signin.offline") } };
  }
}

export default function SignInForm() {
  const router       = useRouter();
  const searchParams = useSearchParams();
  const { refresh }  = useAuth();
  const { resolvedTheme } = useTheme();

  const [creating, setCreating] = useState(false);
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [name,     setName]     = useState("");
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState<string | null>(null);
  const [success,  setSuccess]  = useState<string | null>(null);
  const [gisReady, setGisReady] = useState(false);
  const googleButton = useRef<HTMLDivElement>(null);

  const finish = useCallback(async () => {
    const user = await refresh();
    router.push(afterSignIn({
      role:        user?.role,
      callbackUrl: searchParams.get("callbackUrl"),
      from:        searchParams.get("from"),
      origin:      window.location.origin,
    }));
    router.refresh();
  }, [refresh, router, searchParams]);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const res = await postJson("/api/auth/login", { email, password });
      if (res.ok) await finish();
      else setError(res.data.error ?? t("signin.failed"));
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError(null); setSuccess(null);
    try {
      const res = await postJson("/api/auth/register", { name, email, password });
      if (!res.ok) {
        setError(res.data.error ?? t("signin.registerFailed"));
      } else if (res.status === 201) {
        setSuccess(t("signin.created"));
        await finish();
      } else {
        // The generic answer for an email that may already exist: try these credentials, as before.
        const login = await postJson("/api/auth/login", { email, password });
        if (login.ok) await finish();
        else setSuccess(res.data.message ?? t("signin.maybeCreated"));
      }
    } finally {
      setLoading(false);
    }
  }

  const handleGoogleCredential = useCallback(async (credential?: string) => {
    if (!credential) { setError(t("signin.googleFailed")); return; }
    setLoading(true); setError(null);
    try {
      const res = await postJson("/api/auth/google", { credential });
      if (res.ok) await finish();
      else setError(res.data.error ?? t("signin.googleFailed"));
    } finally {
      setLoading(false);
    }
  }, [finish]);

  useEffect(() => {
    const gis = window.google?.accounts.id;
    if (!gisReady || !gis || !GOOGLE_CLIENT_ID) return;
    gis.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => void handleGoogleCredential(r.credential), ux_mode: "popup" });
  }, [gisReady, handleGoogleCredential]);

  useEffect(() => {
    const gis = window.google?.accounts.id;
    const el = googleButton.current;
    if (!gisReady || !gis || !el || !GOOGLE_CLIENT_ID) return;
    el.replaceChildren(); // drawn again when the theme changes
    gis.renderButton(el, {
      theme: resolvedTheme === "dark" ? "filled_black" : "outline",
      size: "large",
      shape: "pill",
      text: "continue_with",
      width: Math.min(320, el.clientWidth),
    });
  }, [gisReady, resolvedTheme]);

  const title = t(creating ? "signin.create" : "account.signIn");
  return (
    <SignInPanel>
      <h1 className="m-0 mb-5 font-display text-2xl font-semibold text-ink">{title}</h1>

      <form onSubmit={creating ? handleRegister : handleSignIn} className="flex flex-col gap-4">
        {creating && <Input label={t("signin.name")} name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
        <Input label={t("signin.email")} name="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input
          key={creating ? "new" : "current"} // a new field, so password managers read its autocomplete again
          label={t(creating ? "signin.newPassword" : "signin.password")}
          name="password"
          type="password"
          autoComplete={creating ? "new-password" : "current-password"}
          minLength={creating ? 10 : undefined}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p role="alert" className="m-0 text-sm font-semibold text-signal">{error}</p>}
        {success && <p role="status" className="m-0 text-sm text-ink">{success}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={loading}>{loading ? t("signin.wait") : title}</Button>
      </form>

      {GOOGLE_CLIENT_ID && (
        <>
          <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onReady={() => setGisReady(true)} />
          <p className="my-4 text-center text-sm text-ink-muted">{t("signin.or")}</p>
          <div ref={googleButton} className="flex min-h-11 justify-center" />
        </>
      )}

      <p className="m-0 mt-4 flex flex-wrap items-center justify-center text-sm text-ink-muted">
        {t(creating ? "signin.haveAccount" : "signin.newHere")}
        <Button variant="ghost" className="px-3 text-accent" onClick={() => { setCreating(!creating); setError(null); setSuccess(null); }}>
          {t(creating ? "account.signIn" : "signin.create")}
        </Button>
      </p>
    </SignInPanel>
  );
}
