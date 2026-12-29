"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/components/auth/AuthProvider";
import { afterSignIn } from "@/lib/auth/callback";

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
    return { ok: false, status: 0, data: { error: "Network error. Please check your connection and try again." } };
  }
}

export default function SignInForm() {
  const router       = useRouter();
  const searchParams = useSearchParams();
  const { refresh }  = useAuth();

  const [tab,      setTab]      = useState<"signin" | "register">("signin");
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
      else setError(res.data.error ?? "Sign-in failed. Please try again.");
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
        setError(res.data.error ?? "Registration failed.");
      } else if (res.status === 201) {
        setSuccess("Account created! Signing you in…");
        await finish();
      } else {
        // The generic answer for an email that may already exist: try these credentials, as before.
        const login = await postJson("/api/auth/login", { email, password });
        if (login.ok) await finish();
        else setSuccess(res.data.message ?? "If this email is available, your account has been created.");
      }
    } finally {
      setLoading(false);
    }
  }

  const handleGoogleCredential = useCallback(async (credential?: string) => {
    if (!credential) { setError("Google sign-in failed. Please try again."); return; }
    setLoading(true); setError(null);
    try {
      const res = await postJson("/api/auth/google", { credential });
      if (res.ok) await finish();
      else setError(res.data.error ?? "Google sign-in failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [finish]);

  useEffect(() => {
    const gis = window.google?.accounts.id;
    if (!gisReady || !gis || !googleButton.current || !GOOGLE_CLIENT_ID) return;
    gis.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => void handleGoogleCredential(r.credential), ux_mode: "popup" });
    gis.renderButton(googleButton.current, { theme: "filled_black", size: "large", text: "continue_with", width: 320 });
  }, [gisReady, handleGoogleCredential]);

  return (
    <main className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="text-3xl font-bold text-orange-500 mb-1">⚖ LokTantra</div>
          <p className="text-slate-400 text-sm">Indian Democracy Platform</p>
        </div>

        <div className="rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
          <div className="flex rounded-lg bg-slate-800 p-1 mb-6">
            {(["signin", "register"] as const).map((t) => (
              <button
                key={t}
                onClick={() => { setTab(t); setError(null); setSuccess(null); }}
                className={`flex-1 py-1.5 text-sm rounded-md font-medium transition-colors ${
                  tab === t ? "bg-slate-700 text-slate-100" : "text-slate-400 hover:text-slate-300"
                }`}
              >
                {t === "signin" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          {error   && <div className="mb-4 px-3 py-2 rounded-lg bg-red-950/50 border border-red-800 text-red-300 text-sm">{error}</div>}
          {success && <div className="mb-4 px-3 py-2 rounded-lg bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-sm">{success}</div>}

          {tab === "signin" && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <Field label="Email" type="email" value={email} onChange={setEmail} required />
              <Field label="Password" type="password" value={password} onChange={setPassword} required />
              <SubmitButton loading={loading} label="Sign in" />
            </form>
          )}

          {tab === "register" && (
            <form onSubmit={handleRegister} className="space-y-4">
              <Field label="Full name (optional)" type="text" value={name} onChange={setName} />
              <Field label="Email" type="email" value={email} onChange={setEmail} required />
              <Field label="Password (10+ characters)" type="password" value={password} onChange={setPassword} required />
              <SubmitButton loading={loading} label="Create account" />
            </form>
          )}

          {GOOGLE_CLIENT_ID && (
            <>
              <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onReady={() => setGisReady(true)} />
              <div className="flex items-center gap-3 my-5">
                <div className="flex-1 h-px bg-slate-700" />
                <span className="text-xs text-slate-600">or</span>
                <div className="flex-1 h-px bg-slate-700" />
              </div>
              <div ref={googleButton} className="flex justify-center min-h-[44px]" />
            </>
          )}
        </div>

        <p className="text-center text-xs text-slate-600 mt-6">
          LokTantra is a politically neutral civic information platform.{" "}
          <Link href="/" className="text-slate-500 hover:text-slate-400">Back to home</Link>
        </p>
      </div>
    </main>
  );
}

function Field({ label, type, value, onChange, required }: {
  label: string; type: string; value: string;
  onChange: (v: string) => void; required?: boolean;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-400 mb-1.5">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="w-full px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-sm placeholder:text-slate-600 focus:outline-hidden focus:border-orange-500 transition-colors"
      />
    </div>
  );
}

function SubmitButton({ loading, label }: { loading: boolean; label: string }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="w-full py-2.5 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors"
    >
      {loading ? "Please wait…" : label}
    </button>
  );
}
