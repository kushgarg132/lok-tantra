import type { MessageKey } from "@/lib/i18n";

export const HUBS: readonly { id: string; href: string; label: MessageKey }[] = [
  { id: "ask", href: "/", label: "nav.ask" },
  { id: "power", href: "/power-explorer", label: "nav.power" },
  { id: "constitution", href: "/constitution", label: "nav.constitution" },
  { id: "me", href: "/representatives", label: "nav.me" },
  { id: "elections", href: "/elections", label: "nav.elections" },
];

export function isActive(href: string, pathname: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}
