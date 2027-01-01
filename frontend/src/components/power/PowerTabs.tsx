import type { ReactNode } from "react";
import Link from "next/link";
import type { HierarchyView } from "@/types/views/hierarchy";
import { hierarchyHref } from "@/lib/power/hierarchy-model";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** A row of links to sibling pages; the current one is filled. `scroll`: one line that moves sideways on a phone. */
export function LinkTabs({ label, tabs, current, scroll }: { scroll?: boolean; label: string; tabs: { id: string; href: string; label: string }[]; current: string }) {
  return (
    <nav aria-label={label} className="max-w-full">
      <ul className={cn("surface-solid m-0 inline-flex list-none gap-1 rounded-full p-1", scroll ? "max-w-full overflow-x-auto" : "flex-wrap")}>
        {tabs.map((tab) => (
          <li key={tab.id}>
            <Link href={tab.href} aria-current={tab.id === current ? "page" : undefined}
              className={cn("inline-flex min-h-11 items-center whitespace-nowrap rounded-full font-semibold no-underline", scroll ? "px-2.5 text-sm sm:px-4 sm:text-[15px]" : "px-4 text-[15px]", focusRing, tab.id === current ? "bg-accent text-accent-ink" : "text-ink hover:bg-chip")}>
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const PAGES = { board: "/power", hierarchy: "/power/hierarchy", courts: "/power/courts", administration: "/power/administration" } as const;
type Page = keyof typeof PAGES;
export const PowerTabs = ({ current }: { current: Page }) => (
  <LinkTabs scroll label={t("power.tabs.label")} current={current} tabs={(Object.keys(PAGES) as Page[]).map((id) => ({ id, href: PAGES[id], label: t(`power.tabs.${id}`) }))} />
);

// "All India" holds the whole Union chart, so whoever may open it does not need both.
const chartsFor = (states: boolean) => (states ? ["india", "courts", "state"] as const : ["union", "courts"] as const);
/** Title and tabs of every hierarchy page. `states`: this visitor may open the State charts. */
export function HierarchyHead({ chart, states, children }: { chart: HierarchyView["chart"]; states: boolean; children?: ReactNode }) {
  return (
    <>
      <h1 className="m-0 max-w-[18ch] text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("hierarchy.title")}</h1>
      <p className="m-0 mt-3 max-w-[60ch] text-lg">{t("hierarchy.lead")}</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-4">
        <PowerTabs current="hierarchy" />
        <LinkTabs label={t("hierarchy.charts")} current={chart} tabs={chartsFor(states).map((c) => ({ id: c, href: hierarchyHref({ chart: c }), label: t(`hierarchy.chart.${c}`) }))} />
        {children}
      </div>
    </>
  );
}
