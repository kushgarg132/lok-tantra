import type { ReactNode } from "react";
import Link from "next/link";
import type { HierarchyView } from "@/types/views/hierarchy";
import { hierarchyHref } from "@/lib/power/hierarchy-model";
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

const CHARTS = ["union", "courts", "state"] as const;
/** Title and tabs of every hierarchy page. `states`: this visitor may open the State charts. */
export function HierarchyHead({ chart, states, children }: { chart: HierarchyView["chart"]; states: boolean; children?: ReactNode }) {
  return (
    <>
      <h1 className="m-0 max-w-[18ch] text-balance font-display text-[34px] font-medium leading-[1.1] tracking-[-0.02em] md:text-5xl">{t("hierarchy.title")}</h1>
      <p className="m-0 mt-3 max-w-[60ch] text-lg">{t("hierarchy.lead")}</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-4">
        <PowerTabs current="hierarchy" />
        <LinkTabs label={t("hierarchy.charts")} current={chart} tabs={CHARTS.filter((c) => c !== "state" || states).map((c) => ({ id: c, href: hierarchyHref({ chart: c }), label: t(`hierarchy.chart.${c}`) }))} />
        {children}
      </div>
    </>
  );
}
