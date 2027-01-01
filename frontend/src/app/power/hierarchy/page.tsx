import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HierarchyChart } from "@/components/power/HierarchyChart";
import { StateList } from "@/components/power/StateList";
import { coverageGet } from "@/lib/api/coverage";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { HierarchyView } from "@/types/views/hierarchy";
import type { JurisdictionView } from "@/types/views/jurisdiction";
import { coveragePublic } from "@shared/flags";

export const dynamic = "force-dynamic";

type Search = Promise<{ chart?: string | string[]; code?: string | string[] }>;
const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const hidden = ["state", "india"].includes(first((await searchParams).chart) ?? "") && !coveragePublic();
  return { title: t("hierarchy.metaTitle"), description: t("hierarchy.metaDescription"), robots: hidden ? { index: false } : undefined };
}

/** undefined: the backend failed; null: this visitor may not see it, or it does not exist. */
const ask = <T,>(path: string) => coverageGet<T>(path).catch((err: unknown) => { console.error(`[api] ${String(err)}`); return undefined; });

/**
 * The Union chart is one page for everybody and the CDN keeps it. Until COVERAGE_PUBLIC is on, an admin also gets the High
 * and Supreme Court judges, the All India chart and the State charts, on addresses with ?chart=, which no shared cache keeps (next.config.mjs).
 */
export default async function HierarchyPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const open = coveragePublic();
  const asked = first(params.chart);
  const union = "/api/views/hierarchy?chart=union", courts = "/api/views/hierarchy?chart=courts";

  if (asked === "state") {
    const code = first(params.code);
    if (!code) {
      const india = await ask<JurisdictionView>("/api/views/jurisdiction/IN");
      if (india === null) notFound();
      return <StateList states={india && india.children.filter((c) => c.kind === "STATE")} />;
    }
    if (!/^IN-[A-Z]{2}$/.test(code)) notFound(); // the backend answers 400, which would read as a failure
    const view = await ask<HierarchyView>(`/api/views/hierarchy/state/${encodeURIComponent(code)}`);
    if (view === null) notFound();
    return <HierarchyChart key={code} view={view ?? null} chart="state" profiles={open} states />;
  }
  if (asked === "courts") {
    const [full, india] = open ? [null, null] : await Promise.all([ask<HierarchyView>(courts), ask<JurisdictionView>("/api/views/jurisdiction/IN")]);
    const view = full ?? await apiGetSoon<HierarchyView>(courts, { revalidate: FACT_REVALIDATE });
    return <HierarchyChart key="courts" view={view} chart="courts" profiles={open} states={open || !!india} />;
  }
  if (asked === "india" || open) {
    const view = await ask<HierarchyView>("/api/views/hierarchy?chart=india");
    if (view === null) notFound();
    return <HierarchyChart key="india" view={view ?? null} chart="india" profiles={open} states />;
  }
  return <HierarchyChart key="union" view={await apiGetSoon<HierarchyView>(union, { revalidate: FACT_REVALIDATE })} chart="union" profiles={false} />;
}
