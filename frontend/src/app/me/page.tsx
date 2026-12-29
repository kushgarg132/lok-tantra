import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { coveragePublic } from "@shared/flags";
import { Area, type AreaSearch } from "@/components/area/Area";
import { PlacePicker } from "@/components/coverage/PlacePicker";
import { PeoplePlaceSearch } from "@/components/search/PeoplePlaceSearch";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { coverageGet } from "@/lib/api/coverage";
import { t } from "@/lib/i18n";
import type { JurisdictionView } from "@/types/views/jurisdiction";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return { title: t("area.metaTitle"), robots: coveragePublic() ? undefined : { index: false } };
}

/** Your area after launch (Stories 8.15, 10.11): the finder of /representatives, name search (Story 12.1), the picker of an assembly constituency, and every State as a plain link for when scripts do not run. */
export default async function MePage({ searchParams }: { searchParams: Promise<AreaSearch> }) {
  const india = await coverageGet<JurisdictionView>("/api/views/jurisdiction/IN");
  if (!india) notFound();
  const states = india.children.filter((c) => c.kind === "STATE");
  return (
    <article className="mx-auto max-w-[1200px] px-4 py-8 font-body text-ink md:py-12">
      <Area action="/me" search={await searchParams} />
      <section aria-labelledby="assembly" className="mt-16 max-w-2xl md:mt-24">
        <h2 id="assembly" className="m-0 mb-5 scroll-mt-28 font-display text-2xl font-medium tracking-[-0.02em] md:text-3xl">{t("area.more")}</h2>
        <PeoplePlaceSearch />
        <PlacePicker states={states} />
      </section>
      <section aria-labelledby="me-states" className="mt-10 border-t border-line pt-3">
        <h2 id="me-states" className={`m-0 mb-3 text-ink-muted ${labelCaps}`}>{t("me.allStates")}</h2>
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
          {states.map((s) => <li key={s.code}><Link href={`/place/${s.code}`} className={`underline ${focusRing}`}>{s.name}</Link></li>)}
        </ul>
      </section>
    </article>
  );
}
