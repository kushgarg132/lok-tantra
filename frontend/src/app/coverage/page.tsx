import type { Metadata } from "next";
import { CoverageReport } from "@/components/coverage/CoverageReport";
import { apiGetOr, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { CoverageView } from "@/types/views/coverage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("coverage.title"), description: t("coverage.description") };

const EMPTY: CoverageView = { generatedAt: null, layers: [], tiers: [], states: [], accuracy: [] };

/** Story 13.1: the daily snapshot changes once a day; State names are Facts, so the page keeps the 10-minute hide bound. */
export default async function CoveragePage() {
  return <CoverageReport view={await apiGetOr<CoverageView>("/api/coverage", EMPTY, { revalidate: FACT_REVALIDATE })} />;
}
