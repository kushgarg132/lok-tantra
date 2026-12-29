"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

const Placeholder = () => <div aria-hidden className="size-11 rounded-full bg-chip motion-safe:animate-pulse" />;

const AccountMenu = dynamic(() => import("./AccountMenu"), { ssr: false, loading: Placeholder });

// Its own component: rendered only once the session is known, so never in a prerender, where useSearchParams needs Suspense.
function SignInLink() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  // Already there, and a link without its callbackUrl would lose where the person was going.
  if (pathname === "/auth/signin") return null;
  return (
    <Link
      href={`/auth/signin?from=${encodeURIComponent(query ? `${pathname}?${query}` : pathname)}`}
      className={`flex min-h-11 items-center whitespace-nowrap rounded-full bg-accent px-4 text-[15px] font-semibold text-accent-ink no-underline transition-opacity hover:opacity-90 ${focusRing}`}
    >
      {t("account.signIn")}
    </Link>
  );
}

export default function UserMenu() {
  const { user, status, signOut } = useAuth();
  const router = useRouter();
  if (status === "loading") return <Placeholder />;
  if (!user) return <SignInLink />;
  return <AccountMenu user={user} onSignOut={async () => { await signOut(); router.push("/"); router.refresh(); }} />;
}
