import type { Metadata } from "next";
import { apiGetOr, FACT_REVALIDATE } from "@/lib/api/server";
import { BillsList } from "@/components/acts/BillsList";
import { t } from "@/lib/i18n";
import type { ActsView } from "@/types/views/acts";
import type { BillsView } from "@/types/views/bills";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Acts of Parliament",
  description: "Central Acts recently enacted and the bills before Parliament, each with its source and last-updated date",
};

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmt = (iso: string) => dateFmt.format(new Date(iso));

export default async function ActsPage() {
  // shortcut: the newest 100 only; add paging (the view takes offset) once the feed has stored more.
  const [{ acts, total }, bills] = await Promise.all([
    apiGetOr<ActsView>("/api/views/acts?limit=100", { acts: [], total: 0, limit: 100, offset: 0 }, { revalidate: FACT_REVALIDATE }),
    apiGetOr<BillsView | null>("/api/views/bills", null, { revalidate: FACT_REVALIDATE }), // null: backend unreachable
  ]);

  return (
    <div className="min-h-screen">
      <section className="border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-10">
          <h1 className="text-3xl md:text-4xl font-display font-extrabold tracking-tight">Acts of Parliament</h1>
          <p className="mt-3 text-lg text-slate-600 dark:text-slate-400 max-w-3xl">
            Central Acts as published on India Code, newest first. Summaries are written in plain language and checked by a person before they appear.
          </p>
        </div>
      </section>
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8">
        {acts.length === 0 ? (
          <p className="text-slate-600 dark:text-slate-400">No Acts recorded yet.</p>
        ) : (
          <ul className="space-y-4">
            {acts.map((a) => (
              <li key={a.id} className="card p-4">
                <h2 className="font-semibold text-lg">{a.title}</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">Enacted {fmt(a.enactedOn)}</p>
                {a.summary && <p className="mt-2 text-slate-700 dark:text-slate-300">{a.summary}</p>}
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {a.source ? (
                    <>
                      Source: <a href={a.source.url} className="underline" target="_blank" rel="noopener noreferrer">{a.source.publisher}</a>
                      {" · "}Last updated {fmt(a.source.lastUpdated)}
                    </>
                  ) : "Source not recorded"}
                </p>
              </li>
            ))}
          </ul>
        )}
        {total > acts.length && <p className="mt-6 text-sm text-slate-500">Showing the newest {acts.length} of {total}.</p>}
      </section>
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-8">
        <h2 className="mb-4 font-display text-2xl font-medium">{t("bills.title")}</h2>
        <BillsList bills={bills?.bills ?? null} />
      </section>
    </div>
  );
}
