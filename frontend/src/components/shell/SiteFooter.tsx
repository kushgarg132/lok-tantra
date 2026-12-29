import Link from "next/link";
import { focusRing } from "@/components/ui/focus";
import { cn } from "@/lib/utils";
import { ThemeChoice } from "./ThemeChoice";
import { t, type MessageKey } from "@/lib/i18n";

const link = `inline-flex min-h-11 items-center underline ${focusRing}`;

export const LEGAL_LINKS: { href: string; label: MessageKey }[] = [
  { href: "/terms", label: "footer.terms" },
  { href: "/privacy", label: "footer.privacy" },
  { href: "/takedown", label: "footer.takedown" },
  { href: "/photo-credits", label: "footer.photoCredits" },
];

/** Every page's footer (Story 13.7, CV-FR-20). `className` carries the mobile space for the fixed bars. */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer className={cn("border-t border-line px-4 py-4 font-body text-sm text-ink", className)}>
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-8 gap-y-2">
      <nav aria-label={t("footer.label")}>
        <ul className="m-0 flex list-none flex-wrap gap-x-6 p-0">
          <li><Link href="/guides" className={link}>{t("footer.guides")}</Link></li>
          {LEGAL_LINKS.map((l) => (
            <li key={l.href}><Link href={l.href} className={link}>{t(l.label)}</Link></li>
          ))}
        </ul>
      </nav>
      <ThemeChoice />
      </div>
    </footer>
  );
}
