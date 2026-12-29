import type { Metadata } from "next";
import { apiGetOr, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import { parseParams } from "@/lib/power/power-model";
import type { PowerView } from "@/types/views/power";
import { PowerBoard } from "@/components/power/PowerBoard";
import { todayInIndia } from "@shared/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("power.metaTitle"), description: t("power.metaDescription") };

type Search = Promise<{ office?: string | string[]; focus?: string | string[]; on?: string | string[] }>;

export default async function PowerPage({ searchParams }: { searchParams: Search }) {
  const today = todayInIndia();
  const [params, view] = await Promise.all([searchParams, apiGetOr<PowerView | null>("/api/views/power", null, { revalidate: FACT_REVALIDATE })]);
  return <PowerBoard view={view} initial={parseParams(params, view ?? { offices: [], events: [] }, today)} today={today} />;
}
