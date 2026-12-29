import type { Metadata } from "next";
import Link from "next/link";
import { focusRing } from "@/components/ui/focus";
import { apiGetOr, FACT_REVALIDATE } from "@/lib/api/server";
import { t } from "@/lib/i18n";
import type { PhotoCredits } from "@/types/views/photo-credits";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("credits.title"), description: t("credits.lead") };

const PAGE = 100;
const link = `inline-flex min-h-11 items-center underline ${focusRing}`;

export default async function PhotoCreditsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const asked = Number((await searchParams).page);
  const page = Number.isInteger(asked) && asked >= 1 && asked <= 1000 ? asked : 1;
  const view = await apiGetOr<PhotoCredits | null>(`/api/views/photo-credits?limit=${PAGE}&offset=${(page - 1) * PAGE}`, null, { revalidate: FACT_REVALIDATE });
  const last = Math.max(1, Math.ceil((view?.total ?? 0) / PAGE));
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 font-body text-ink md:py-12">
      <h1 className="m-0 font-display text-3xl font-medium tracking-[-0.02em] md:text-4xl">{t("credits.title")}</h1>
      <p className="m-0 mt-3 text-ink-muted">{t("credits.lead")}</p>
      {!view ? <p role="alert" className="mt-8">{t("credits.failed")}</p> : !view.items.length ? <p className="mt-8">{t("credits.none")}</p> : (
        <ul className="m-0 mt-8 list-none p-0">
          {view.items.map((c) => (
            <li key={`${c.name}|${c.page}`} className="flex flex-col gap-x-6 border-t border-line-soft py-2 sm:flex-row sm:items-center sm:justify-between">
              <span>{c.name}</span>
              <span className="min-w-0 break-words text-sm text-ink-muted sm:text-right">{t("person.photoBy", { author: c.author })}, <a href={c.page} className={link}>{c.licence}</a></span>
            </li>
          ))}
        </ul>
      )}
      {last > 1 && (
        <nav aria-label={t("credits.pages")} className="mt-6 flex items-center justify-between gap-4">
          {page > 1 ? <Link className={link} href={`/photo-credits?page=${page - 1}`}>{t("credits.previous")}</Link> : <span />}
          <span className="text-sm text-ink-muted">{t("credits.page", { page, last })}</span>
          {page < last ? <Link className={link} href={`/photo-credits?page=${page + 1}`}>{t("credits.next")}</Link> : <span />}
        </nav>
      )}
    </article>
  );
}
