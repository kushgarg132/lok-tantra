import type { ActsView } from "@/types/views/acts";
import { asText, formatDate, safeHref } from "@/components/coverage/format";
import { t } from "@/lib/i18n";

/** Central Acts, newest first, each with its source and date. null: the backend did not answer. */
export function ActsList({ view }: { view: ActsView | null }) {
  if (!view?.acts.length) return <p className="m-0 mt-3 text-ink-muted">{t(view ? "acts.none" : "acts.failed")}</p>;
  return (
    <>
      <ul className="m-0 mt-5 list-none space-y-4 p-0">
        {view.acts.map((a) => {
          const href = a.source ? safeHref(a.source.url) : undefined;
          return (
            <li key={a.id} className="surface-solid rounded-card p-4">
              <h3 className="m-0 text-lg font-semibold">{a.title}</h3>
              <p className="m-0 mt-1 text-sm text-ink-muted">{t("acts.enacted", { date: formatDate(a.enactedOn) })}</p>
              {a.summary && <p className="m-0 mt-2">{asText(a.summary)}</p>}
              <p className="m-0 mt-2 text-xs text-ink-muted">
                {a.source ? <>{t("acts.source")} {href ? <a href={href} className="underline" target="_blank" rel="noopener noreferrer">{a.source.publisher}</a> : a.source.publisher} · {t("acts.updated", { date: formatDate(a.source.lastUpdated) })}</> : t("acts.noSource")}
              </p>
            </li>
          );
        })}
      </ul>
      {view.total > view.acts.length && <p className="m-0 mt-5 text-sm text-ink-muted">{t("acts.newest", { n: view.acts.length, total: view.total })}</p>}
    </>
  );
}
