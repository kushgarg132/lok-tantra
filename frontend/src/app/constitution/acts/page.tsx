import type { Metadata } from "next";
import { BillsList } from "@/components/acts/BillsList";
import { ActsList } from "@/components/constitution/ActsList";
import { Head } from "@/components/constitution/Head";
import { apiGetSoon, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { ActsView } from "@/types/views/acts";
import type { BillsView } from "@/types/views/bills";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("acts.metaTitle"), description: t("acts.lead") };

const h2 = "m-0 font-display text-2xl font-medium tracking-[-0.02em] md:text-3xl";

export default async function ActsPage() {
  // shortcut: the newest 100 only; add paging (the view takes offset) once the feed has stored more.
  const [acts, bills] = await Promise.all([
    apiGetSoon<ActsView>("/api/views/acts?limit=100", { revalidate: FACT_REVALIDATE }),
    apiGetSoon<BillsView>("/api/views/bills", { revalidate: FACT_REVALIDATE }),
  ]);
  const actsPart = <section aria-labelledby="acts" className="mt-12"><h2 id="acts" className={h2}>{t("acts.title")}</h2><p className="m-0 mt-2 text-lg">{t("acts.lead")}</p><ActsList view={acts} /></section>;
  const billsPart = <section aria-labelledby="bills" className="mt-12"><h2 id="bills" className={`${h2} mb-5`}>{t("bills.title")}</h2><BillsList bills={bills?.bills ?? null} /></section>;
  return (
    <Head current="acts">
      <div className="max-w-3xl">
        {acts?.acts.length ? <>{actsPart}{billsPart}</> : <>{billsPart}{actsPart}</>}
      </div>
    </Head>
  );
}
