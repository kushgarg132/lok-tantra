import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { coveragePublic } from "@shared/flags";
import { OfficeTemplate } from "@/components/coverage/OfficeTemplate";
import { coverageGet } from "@/lib/api/coverage";
import { t } from "@/lib/i18n";
import type { OfficeView } from "@/types/views/office";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** The Position id is the URL (Story 9.11); anything else is not looked up. cache(): metadata and page share one request. */
const load = cache(async (id: string): Promise<OfficeView | null> =>
  /^[A-Za-z0-9_-]{1,64}$/.test(id) ? coverageGet<OfficeView>(`/api/views/office/${id}`) : null);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const robots = coveragePublic() ? undefined : { index: false };
  const office = await load((await params).id).catch(() => null);
  return office ? { title: office.title, description: t("office.description", { name: office.title }), robots } : { robots };
}

export default async function OfficePage({ params }: Params) {
  const office = await load((await params).id);
  if (!office) notFound();
  return <OfficeTemplate office={office} />;
}
