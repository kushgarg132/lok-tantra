import type { Metadata } from "next";
import { HierarchyChart } from "@/components/power/HierarchyChart";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { HierarchyView } from "@/types/views/hierarchy";
import { coveragePublic } from "@shared/flags";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("hierarchy.metaTitle"), description: t("hierarchy.metaDescription") };

export default async function HierarchyPage({ searchParams }: { searchParams: Promise<{ chart?: string | string[] }> }) {
  const chart = (await searchParams).chart === "courts" ? "courts" : "union";
  const view = await apiGetSoon<HierarchyView>(`/api/views/hierarchy?chart=${chart}`, { revalidate: FACT_REVALIDATE });
  return <HierarchyChart key={chart} view={view} chart={chart} profiles={coveragePublic()} />;
}
