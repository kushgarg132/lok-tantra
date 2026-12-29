import type { MessageKey } from "@/lib/i18n";

/** `also`: other path prefixes that belong to the hub (the Me hub covers /me, /place and the old /representatives). */
export type Hub = { id: string; href: string; label: MessageKey; also?: readonly string[] };

/** The hubs; "me" is /me once COVERAGE_PUBLIC is on (Story 8.15). The flag is server-only, so the layout passes it in. */
export function hubs(coveragePublic: boolean): readonly Hub[] {
  return [
    { id: "home", href: "/", label: "nav.home", also: ["/a"] },
    { id: "power", href: "/power-explorer", label: "nav.power" },
    { id: "me", href: coveragePublic ? "/me" : "/representatives", label: "nav.me", also: ["/me", "/place", "/representatives"] },
    { id: "constitution", href: "/constitution", label: "nav.constitution" },
    { id: "elections", href: "/elections", label: "nav.elections" },
  ];
}

export function isActive(href: string, pathname: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

/** A hub is current on its own path or on one of its `also` prefixes. */
export const hubActive = (h: Hub, pathname: string): boolean => [h.href, ...(h.also ?? [])].some((p) => isActive(p, pathname));
