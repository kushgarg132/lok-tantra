import type { Metadata } from "next";
import { Elections } from "@/components/elections/Elections";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { ElectionsView } from "@/types/views/elections";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("elections.metaTitle"), description: t("elections.lead") };

export default async function ElectionsPage() {
  return <Elections view={await apiGetSoon<ElectionsView>("/api/views/elections/overview", { revalidate: FACT_REVALIDATE })} />;
}
