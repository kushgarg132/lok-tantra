import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isRealIsoDate, todayInIndia } from "@shared/dates";
import { coveragePublic } from "@shared/flags";
import { PlaceTemplate } from "@/components/coverage/PlaceTemplate";
import { coverageGet } from "@/lib/api/coverage";
import { t } from "@/lib/i18n";
import type { JurisdictionView } from "@/types/views/jurisdiction";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ code: string }>; searchParams: Promise<{ on?: string | string[] }> };

/** ?on= (Story 9.12): a real past date. Today is the plain page; an impossible or future date shows today and says so. */
async function dateOf(searchParams: Params["searchParams"]): Promise<{ on?: string; badDate?: boolean }> {
  const on = [(await searchParams).on].flat().pop();
  const today = todayInIndia();
  if (!on || on === today) return {};
  return isRealIsoDate(on) && on < today ? { on } : { badDate: true };
}

/** P7 codes (IN, IN-KL, PC-IN-KL-4) are the URL; anything else is not looked up. cache(): metadata and page share one request. */
const load = cache(async (code: string, on?: string): Promise<JurisdictionView | null> =>
  /^[A-Z0-9-]{2,32}$/.test(code) ? coverageGet<JurisdictionView>(`/api/views/jurisdiction/${code}${on ? `?on=${on}` : ""}`) : null);

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const robots = coveragePublic() ? undefined : { index: false };
  const place = await load((await params).code, (await dateOf(searchParams)).on).catch(() => null);
  return place ? { title: place.name, description: t("place.description", { name: place.name }), robots } : { robots };
}

export default async function PlacePage({ params, searchParams }: Params) {
  const { on, badDate } = await dateOf(searchParams);
  const place = await load((await params).code, on);
  if (!place) notFound();
  return <PlaceTemplate place={place} on={on} badDate={badDate} />;
}
