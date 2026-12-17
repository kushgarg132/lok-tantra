import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { coveragePublic } from "@shared/flags";
import { PlaceTemplate } from "@/components/coverage/PlaceTemplate";
import { coverageGet } from "@/lib/api/coverage";
import { t } from "@/lib/i18n";
import type { JurisdictionView } from "@/types/views/jurisdiction";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ code: string }> };

/** P7 codes (IN, IN-KL, PC-IN-KL-4) are the URL; anything else is not looked up. cache(): metadata and page share one request. */
const load = cache(async (code: string): Promise<JurisdictionView | null> =>
  /^[A-Z0-9-]{2,32}$/.test(code) ? coverageGet<JurisdictionView>(`/api/views/jurisdiction/${code}`) : null);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const robots = coveragePublic() ? undefined : { index: false };
  const place = await load((await params).code).catch(() => null);
  return place ? { title: place.name, description: t("place.description", { name: place.name }), robots } : { robots };
}

export default async function PlacePage({ params }: Params) {
  const place = await load((await params).code);
  if (!place) notFound();
  return <PlaceTemplate place={place} />;
}
