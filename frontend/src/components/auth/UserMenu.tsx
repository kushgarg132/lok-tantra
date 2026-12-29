"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { useEffect, useRef, useState } from "react";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

const ROLE_BADGE: Record<string, string> = {
  ADMIN:      "bg-red-900/60 text-red-300 border-red-700",
  MODERATOR:  "bg-amber-900/60 text-amber-300 border-amber-700",
  RESEARCHER: "bg-violet-900/60 text-violet-300 border-violet-700",
  USER:       "bg-slate-800 text-slate-400 border-slate-700",
};

const ADMIN_LINKS = [
  { href: "/admin",         label: "account.console" },
  { href: "/admin/updates", label: "account.reviewQueue" },
] as const;

// Its own component: rendered only once the session is known, so never in a prerender, where useSearchParams needs Suspense.
function SignInLink() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  // Already there, and a link without its callbackUrl would lose where the person was going.
  if (pathname === "/auth/signin") return null;
  return (
    <Link
      href={`/auth/signin?from=${encodeURIComponent(query ? `${pathname}?${query}` : pathname)}`}
      className={`flex min-h-11 items-center whitespace-nowrap rounded-full px-4 text-[15px] bg-accent text-accent-ink font-semibold no-underline transition-colors hover:opacity-90 ${focusRing}`}
    >
      {t("account.signIn")}
    </Link>
  );
}

export default function UserMenu() {
  const { user, status, signOut } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (status === "loading") {
    return <div aria-hidden className="size-11 rounded-full bg-chip motion-safe:animate-pulse" />;
  }

  if (!user) {
    return <SignInLink />;
  }

  const role     = user.role ?? "USER";
  const initials = user.name
    ? user.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()
    : user.email?.[0]?.toUpperCase() ?? "?";

  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex size-11 cursor-pointer items-center justify-center rounded-full ${focusRing}`}
        aria-label={t("account.menu")}
        aria-expanded={open}
      >
        <div className="w-8 h-8 rounded-full bg-orange-700 text-white flex items-center justify-center text-sm font-bold select-none">
          {initials}
        </div>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-12 z-50 w-56 rounded-xl border border-slate-700 bg-slate-900 shadow-xl p-1">
            <div className="px-3 py-2 border-b border-slate-700 mb-1">
              <div className="text-sm font-semibold text-slate-200 truncate">{user.name ?? "User"}</div>
              <div className="text-xs text-slate-500 truncate">{user.email}</div>
              <span className={`inline-block mt-1 px-1.5 py-0.5 rounded-sm border text-[10px] font-semibold ${ROLE_BADGE[role] ?? ROLE_BADGE.USER}`}>
                {role}
              </span>
            </div>

            {role === "ADMIN" && ADMIN_LINKS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center px-3 text-sm text-slate-300 no-underline hover:bg-slate-800 rounded-lg transition-colors"
              >
                {t(label)}
              </Link>
            ))}

            <button
              onClick={async () => { setOpen(false); await signOut(); router.push("/"); router.refresh(); }}
              className="w-full flex min-h-11 cursor-pointer items-center px-3 text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-200 rounded-lg transition-colors mt-1"
            >
              {t("account.signOut")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
