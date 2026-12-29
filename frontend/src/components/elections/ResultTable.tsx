import type { ReactNode } from "react";
import { focusRing } from "@/components/ui/focus";
import { t } from "@/lib/i18n";

export interface ResultRow { name: string; value: number; text: string }
const FIRST = 8;

const Rows = ({ rows, max }: { rows: ResultRow[]; max: number }) => (
  <tbody>
    {rows.map((r) => (
      <tr key={r.name} className="border-t border-line-soft">
        <th scope="row" className="w-1/2 py-2.5 pe-3 text-start font-normal leading-5">{r.name}</th>
        <td className="py-2.5 pe-3" aria-hidden><span className="block h-2 rounded-full bg-accent" style={{ width: `${Math.max(1, (r.value / max) * 100).toFixed(1)}%` }} /></td>
        <td className="w-px whitespace-nowrap py-2.5 text-end font-semibold tabular-nums">{r.text}</td>
      </tr>
    ))}
  </tbody>
);

/** Names, a bar and the figure, largest first. More than eight: the rest opens on request. */
export function ResultTable({ caption, name, value, rows, children }: { caption: string; name: string; value: string; rows: ResultRow[]; children?: ReactNode }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const head = (hidden: boolean) => (
    <thead className={hidden ? "sr-only" : "text-sm text-ink-muted"}>
      <tr><th scope="col" className="pb-2 text-start font-normal">{name}</th><td /><th scope="col" className="whitespace-nowrap pb-2 text-end font-normal">{value}</th></tr>
    </thead>
  );
  return (
    <div>
      <table className="w-full border-collapse"><caption className="sr-only">{caption}</caption>{head(false)}<Rows rows={rows.slice(0, FIRST)} max={max} /></table>
      {rows.length > FIRST && (
        <details className="border-t border-line-soft">
          <summary className={`flex min-h-11 cursor-pointer items-center font-semibold text-accent ${focusRing}`}>{t("elections.more", { n: rows.length - FIRST })}</summary>
          <table className="w-full border-collapse"><caption className="sr-only">{caption}</caption>{head(true)}<Rows rows={rows.slice(FIRST)} max={max} /></table>
        </details>
      )}
      {children}
    </div>
  );
}
