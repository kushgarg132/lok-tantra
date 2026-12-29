"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { focusRing, motionColors } from "@/components/ui/focus";
import UserMenu from "@/components/auth/UserMenu";
import { hubActive, hubs } from "./hubs";
import { Logo } from "./Logo";

export function TopNav({ onSearch, coveragePublic = false }: { onSearch: () => void; coveragePublic?: boolean }) {
  const pathname = usePathname();
  return (
    <header style={{ viewTransitionName: "top-nav" }} className="glass glass-liquid sticky top-3 z-40 mx-auto mt-3 flex h-14 w-[calc(100%-2rem)] max-w-[1200px] items-center gap-1 rounded-full py-1.5 pl-5 pr-1.5">
      <Link href="/" aria-label={t("brand.name")} className={`mr-auto flex min-h-11 shrink-0 items-center rounded-full ${focusRing}`}><Logo className="h-4 w-auto min-[360px]:h-5 md:h-4 lg:h-5" /></Link>
      <nav aria-label={t("nav.label")} className="hidden gap-0.5 md:flex">
        {hubs(coveragePublic).map((h) => {
          const current = hubActive(h, pathname);
          return (
            <Link
              key={h.id}
              href={h.href}
              aria-current={current ? "page" : undefined}
              className={cn(`flex min-h-11 items-center whitespace-nowrap rounded-full px-3 font-body text-[15px] font-medium no-underline lg:px-4 ${motionColors} ${focusRing}`, current ? "bg-ink text-bg" : "text-ink hover:bg-chip")}
            >
              {t(h.label)}
            </Link>
          );
        })}
      </nav>
      <button
        type="button"
        onClick={onSearch}
        aria-keyshortcuts="Control+K Meta+K"
        className={`flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-full text-ink hover:bg-chip lg:px-4 ${motionColors} ${focusRing}`}
      >
        <Search aria-hidden className="size-5" strokeWidth={1.75} />
        <span className="sr-only">{t("shell.search")}</span>
        <kbd className="hidden font-body text-sm text-ink-muted lg:inline">Ctrl K</kbd>
      </button>
      <UserMenu />
    </header>
  );
}
