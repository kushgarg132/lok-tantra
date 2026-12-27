import { copy } from "@shared/copy";
import type { AffidavitCaseView } from "@/types/views/candidacy";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { caseDisclaimer, safeHref } from "./format";
import { ReportError } from "./ReportError";
import { factRef } from "./report-model";

const na = <span className="text-ink-muted">{copy.notAvailable}</span>;

/**
 * The cases one person declared in one affidavit (UX-DR30, P6): the only place that lists them. As filed and in filing
 * order, the same look for every person, no colour and no word of ours about how grave a case is.
 */
export function AffidavitCases({ declared, year, filingUrl }: {
  declared: { count: number; cases: AffidavitCaseView[] } | null; year: number; filingUrl: string | null;
}) {
  if (!declared || !filingUrl) return <p className="m-0">{t("ask.cases.none", { na: copy.notAvailable })}</p>;
  const { count, cases } = declared;
  return (
    <>
      <p className="m-0">{t(count === 0 ? "ask.cases.zero" : count === 1 ? "ask.cases.one" : "ask.cases.many", { count, year })}</p>
      {cases.length < count && <p className="m-0 text-ink-muted">{t("affidavit.caseDetails", { n: cases.length, count })}</p>}
      {cases.length > 0 && (
        <ul className="m-0 mt-2 list-none p-0">
          {cases.map((c) => (
            <li key={c.id} className="border-t border-line-soft py-3">
              <p className="m-0 break-words">{c.text}</p>
              <dl className="m-0 mt-1 grid grid-cols-[auto_1fr] gap-x-4">
                <dt>{t("affidavit.sections")}</dt><dd className="m-0 min-w-0 break-words">{c.sections ?? na}</dd>
                <dt>{t("affidavit.status")}</dt><dd className="m-0 min-w-0 break-words">{c.status ?? na}</dd>
              </dl>
              <p className="m-0 mt-1 text-sm text-ink-muted">
                {caseDisclaimer(year)} · <a href={safeHref(filingUrl)} className={`text-ink-muted underline ${focusRing}`}>{t("ask.cases.source")}</a>
              </p>
              <ReportError fact={t("affidavit.case", { year })} fields={(["text", "sections", "status", "*"] as const).map((k) => (
                { ref: factRef("AffidavitCase", k, c.id), label: t(k === "*" ? "report.field.other" : `affidavit.${k}`) }))} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
