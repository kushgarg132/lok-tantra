"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { focusRing, labelCaps, motionColors } from "@/components/ui/focus";
import { hubActive, hubs } from "./hubs";
import { useTheme } from "@/components/providers/ThemeProvider";
import UserMenu from "@/components/auth/UserMenu";

export function TopNav({ onSearch, coveragePublic = false }: { onSearch: () => void; coveragePublic?: boolean }) {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <header className="h-14 border-b-[3px] border-double border-line bg-bg md:h-auto">
      <div className="mx-auto flex h-full max-w-[1440px] items-center gap-3 px-4 lg:gap-6 lg:px-6">
        <Link href="/" className={`mr-auto flex min-h-11 items-center font-display md:mr-0 md:py-3 text-xl font-semibold text-ink no-underline ${focusRing}`}>LokTantra</Link>
        <nav aria-label="Primary" className="hidden flex-1 gap-1 md:flex">
          {hubs(coveragePublic).map((h) => (
            <Link
              key={h.id}
              href={h.href}
              aria-current={hubActive(h, pathname) ? "page" : undefined}
              className={cn(`flex min-h-11 items-center border-b-2 border-transparent px-2 text-ink no-underline lg:px-3 ${labelCaps} ${motionColors} ${focusRing}`, hubActive(h, pathname) && "border-accent text-accent")}
            >
              {t(h.label)}
            </Link>
          ))}
        </nav>
        <button type="button" onClick={onSearch} className={`hidden min-h-11 md:block cursor-pointer rounded-card border border-line px-3 text-ink hover:bg-chip ${labelCaps} ${motionColors} ${focusRing}`}>
          {t("shell.search")} <kbd className="ml-2 hidden font-body lg:inline text-ink-muted">Ctrl K</kbd>
        </button>
        <button type="button" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")} className={`min-h-11 cursor-pointer rounded-card border border-line px-3 text-ink hover:bg-chip ${labelCaps} ${motionColors} ${focusRing}`}>
          {t(resolvedTheme === "dark" ? "shell.themeLight" : "shell.themeDark")}
        </button>
        <UserMenu />
      </div>
    </header>
  );
}
