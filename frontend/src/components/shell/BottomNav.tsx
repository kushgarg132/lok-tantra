"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { focusRing, motionColors } from "@/components/ui/focus";
import { hubActive, hubs } from "./hubs";

export function BottomNav({ coveragePublic = false }: { coveragePublic?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label={t("nav.label")} style={{ viewTransitionName: "bottom-nav" }} className="glass fixed inset-x-2.5 bottom-[calc(0.625rem+env(safe-area-inset-bottom))] z-40 rounded-full p-1 md:hidden">
      <ul className="m-0 flex list-none justify-between p-0">
        {hubs(coveragePublic).map((h) => {
          const current = hubActive(h, pathname);
          return (
            <li key={h.id} className="flex-auto">
              <Link
                href={h.href}
                aria-current={current ? "page" : undefined}
                className={cn(`flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-full px-1 font-body text-xs font-medium no-underline min-[360px]:px-1.5 min-[360px]:text-[13px] ${motionColors} ${focusRing}`, current ? "bg-ink text-bg" : "text-ink")}
              >
                {t(h.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
