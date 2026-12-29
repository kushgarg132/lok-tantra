import type { Metadata } from "next";
import { Administration } from "@/components/power/Administration";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { HierarchyView } from "@/types/views/hierarchy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("administration.metaTitle"), description: t("administration.metaDescription") };

export default async function AdministrationPage() {
  return <Administration view={await apiGetSoon<HierarchyView>("/api/views/hierarchy?chart=union", { revalidate: FACT_REVALIDATE })} />;
}
