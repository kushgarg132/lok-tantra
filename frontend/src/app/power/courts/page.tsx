import type { Metadata } from "next";
import { Courts } from "@/components/power/Courts";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { CourtsView } from "@/types/views/courts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("courts.metaTitle"), description: t("courts.metaDescription") };

export default async function CourtsPage() {
  return <Courts view={await apiGetSoon<CourtsView>("/api/views/courts", { revalidate: FACT_REVALIDATE })} />;
}
