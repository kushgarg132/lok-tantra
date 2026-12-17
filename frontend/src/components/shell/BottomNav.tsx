"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { focusRing, motionColors } from "@/components/ui/focus";
import { hubs, isActive } from "./hubs";

export function BottomNav({ coveragePublic = false }: { coveragePublic?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="m-0 flex list-none p-0">
        {hubs(coveragePublic).map((h) => (
          <li key={h.id} className="flex-1">
            <Link
              href={h.href}
              aria-current={isActive(h.href, pathname) ? "page" : undefined}
              className={cn(`flex min-h-14 items-center justify-center border-t-2 border-transparent px-1 text-center text-[11px] font-semibold uppercase tracking-[0.06em] text-ink no-underline ${motionColors} ${focusRing}`, isActive(h.href, pathname) && "border-accent text-accent")}
            >
              {t(h.label)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
