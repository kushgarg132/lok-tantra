"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { focusRing, motionColors } from "@/components/ui/focus";
import { cn } from "@/lib/utils";
import { ADMIN_PAGES } from "./pages";

/** The eight admin pages, on every one of them. Scrolls sideways on a phone. */
export function AdminNav() {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  useEffect(() => { // on a phone the current page can be past the edge; moves the menu only, never the page
    const on = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (nav.current && on) nav.current.scrollLeft = on.getBoundingClientRect().left - nav.current.getBoundingClientRect().left + nav.current.scrollLeft - 16;
  }, [path]);
  return (
    <nav ref={nav} aria-label="Admin" className="overflow-x-auto border-b border-line">
      <ul className="m-0 flex w-max list-none gap-1 p-1">
        {[{ href: "/admin", title: "Overview" }, ...ADMIN_PAGES].map((p) => (
          <li key={p.href}>
            <Link prefetch={false} href={p.href} aria-current={path === p.href ? "page" : undefined}
              className={cn(`inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold text-ink-muted no-underline hover:bg-chip hover:text-ink ${motionColors} ${focusRing}`, path === p.href && "bg-chip text-ink")}>{p.title}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
