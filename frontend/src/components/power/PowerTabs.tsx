import Link from "next/link";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** A row of links to sibling pages; the current one is filled. */
export function LinkTabs({ label, tabs, current }: { label: string; tabs: { id: string; href: string; label: string }[]; current: string }) {
  return (
    <nav aria-label={label}>
      <ul className="surface-solid m-0 inline-flex list-none flex-wrap gap-1 rounded-full p-1">
        {tabs.map((tab) => (
          <li key={tab.id}>
            <Link href={tab.href} aria-current={tab.id === current ? "page" : undefined}
              className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-[15px] font-semibold no-underline", focusRing, tab.id === current ? "bg-accent text-accent-ink" : "text-ink hover:bg-chip")}>
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const PowerTabs = ({ current }: { current: "board" | "hierarchy" }) => (
  <LinkTabs label={t("power.tabs.label")} current={current} tabs={[
    { id: "board", href: "/power", label: t("power.tabs.board") }, { id: "hierarchy", href: "/power/hierarchy", label: t("power.tabs.hierarchy") },
  ]} />
);
