import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { coveragePublic } from "@shared/flags";
import { Area, parseArea, type AreaSearch } from "@/components/area/Area";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("area.metaTitle"), description: t("area.lead") };

export default async function RepresentativesPage({ searchParams }: { searchParams: Promise<AreaSearch> }) {
  const search = await searchParams;
  // Story 8.15 (M21): /me replaces this page once the coverage pages are public. Temporary: the flag can go off again.
  if (coveragePublic()) redirect(`/me${parseArea(search).query}`);
  return <div className="mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12"><Area action="/representatives" search={search} /></div>;
}
