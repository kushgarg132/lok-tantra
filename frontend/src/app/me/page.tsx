import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { coveragePublic } from "@shared/flags";
import { PinHelper } from "@/components/coverage/PinHelper";
import { PlacePicker } from "@/components/coverage/PlacePicker";
import { PeoplePlaceSearch } from "@/components/search/PeoplePlaceSearch";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { coverageGet } from "@/lib/api/coverage";
import { t } from "@/lib/i18n";
import type { JurisdictionView } from "@/types/views/jurisdiction";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return { title: t("me.title"), robots: coveragePublic() ? undefined : { index: false } };
}

/** Find your MP and MLA (Stories 8.15, 10.11): name search (Story 12.1), the PIN helper (Story 12.10), the picker, and every State as a plain link for when scripts do not run. */
export default async function MePage() {
  const india = await coverageGet<JurisdictionView>("/api/views/jurisdiction/IN");
  if (!india) notFound();
  const states = india.children.filter((c) => c.kind === "STATE");
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 font-body text-ink md:py-12">
      <h1 className="m-0 font-display text-3xl font-semibold md:text-4xl">{t("me.title")}</h1>
      <p className="m-0 mb-6 mt-2">{t("me.intro")}</p>
      <PeoplePlaceSearch />
      <PinHelper />
      <PlacePicker states={states} />
      <section aria-labelledby="me-states" className="mt-10 border-t border-line pt-3">
        <h2 id="me-states" className={`m-0 mb-3 text-ink-muted ${labelCaps}`}>{t("me.allStates")}</h2>
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
          {states.map((s) => <li key={s.code}><Link href={`/place/${s.code}`} className={`underline ${focusRing}`}>{s.name}</Link></li>)}
        </ul>
      </section>
    </article>
  );
}
