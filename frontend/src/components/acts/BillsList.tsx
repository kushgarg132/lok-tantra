import { asText, formatDate, safeHref } from "@/components/coverage/format";
import { t, type MessageKey } from "@/lib/i18n";
import type { BillsViewItem } from "@/types/views/bills";

const STATUS: Record<string, MessageKey> = {
  introduced: "bills.status.introduced", committee: "bills.status.committee", "passed-ls": "bills.status.passed-ls", "passed-rs": "bills.status.passed-rs",
  passed: "bills.status.passed", enacted: "bills.status.enacted", lapsed: "bills.status.lapsed", withdrawn: "bills.status.withdrawn", negatived: "bills.status.negatived",
};
const TYPE: Record<string, MessageKey> = { constitutional: "bills.type.constitutional", money: "bills.type.money", finance: "bills.type.finance" };

/** Stored bills, each with its source link and last-updated date (Story 5.8, AC 5). null: the backend did not answer. */
export function BillsList({ bills }: { bills: BillsViewItem[] | null }) {
  if (!bills?.length) return <p className="m-0 text-ink-muted">{t(bills ? "bills.none" : "bills.failed")}</p>;
  return (
    <ul className="m-0 list-none space-y-4 p-0">
      {bills.map((bill) => {
        // A hidden field is null: its part is left out, never shown as "null".
        const href = bill.source ? safeHref(bill.source.url) : undefined;
        return (
          <li key={bill.id} className="surface-solid rounded-card p-4">
            <h3 className="m-0 text-lg font-semibold">{bill.title}</h3>
            <p className="m-0 mt-1 flex flex-wrap gap-x-3 text-sm">
              {bill.status && <span className="font-semibold">{STATUS[bill.status] ? t(STATUS[bill.status]) : asText(bill.status)}</span>}
              {bill.type && TYPE[bill.type] && <span>{t(TYPE[bill.type])}</span>}
            </p>
            <p className="m-0 mt-1 text-sm text-ink-muted">
              {[bill.ministry, `Introduced${bill.introducedIn ? ` in ${bill.introducedIn}` : ""}${bill.introducedOn ? ` on ${formatDate(bill.introducedOn)}` : ""}`].filter(Boolean).join(" · ")}
            </p>
            {bill.summary && <p className="m-0 mt-2">{bill.summary}{bill.summaryAi && <span className="text-ink-muted"> {t("bills.aiNote")}</span>}</p>}
            <p className="m-0 mt-2 text-xs text-ink-muted">
              Source:{" "}
              {bill.source ? (href ? <a href={href} className="underline" rel="noopener noreferrer" target="_blank">{bill.source.publisher}</a> : bill.source.publisher) : "not available"}
              {" · "}Updated: {bill.lastUpdated ? formatDate(bill.lastUpdated) : "not available"}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
