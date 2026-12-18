import Link from "next/link";
import { focusRing } from "@/components/ui/focus";
import { cn } from "@/lib/utils";
import { t, type MessageKey } from "@/lib/i18n";

export const LEGAL_LINKS: { href: string; label: MessageKey }[] = [
  { href: "/terms", label: "footer.terms" },
  { href: "/privacy", label: "footer.privacy" },
  { href: "/takedown", label: "footer.takedown" },
];

/** Every page's footer (Story 13.7, CV-FR-20). `className` carries the mobile space for the fixed bars. */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer className={cn("border-t border-line px-4 py-4 font-body text-sm text-ink-muted", className)}>
      <nav aria-label={t("footer.label")} className="mx-auto max-w-5xl">
        <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
          {LEGAL_LINKS.map((l) => (
            <li key={l.href}><Link href={l.href} className={`underline ${focusRing}`}>{t(l.label)}</Link></li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
