import Link from "next/link";
import type { ReactNode } from "react";
import { copy } from "@shared/copy";
import type { GroupKind, GroupRow, GroupSort, GroupSortKey } from "@/types/views/group";
import { focusRing, labelCaps } from "@/components/ui/focus";
import { t } from "@/lib/i18n";
import { StaleFlag } from "./badges";
import { formatDate, safeHref } from "./format";
import { ProvenanceLine } from "./ProvenanceLine";

const link = `text-accent underline underline-offset-4 ${focusRing}`;
const na = <span className="text-ink-muted">{copy.notAvailable}</span>;
const RUPEES = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

type Column = { id: string; label: string; sort?: GroupSortKey; cell: (r: GroupRow) => ReactNode };

const name: Column = { id: "name", label: t("group.col.name"), sort: "name", cell: (r) => (
  <span className="flex flex-wrap items-center gap-2 font-semibold">
    {r.holder ? <Link prefetch={false} href={`/p/${r.holder.person.slug}`} className={link}>{r.holder.person.name}</Link>
      : r.vacancy ? t("place.vacantSince", { date: formatDate(r.vacancy.since) }) : na}
    <StaleFlag stale={r.holder?.stale ?? r.vacancy?.stale ?? false} />
  </span>) };
const office: Column = { id: "office", label: t("group.col.office"), cell: (r) => <Link prefetch={false} href={`/o/${r.office.id}`} className={link}>{r.office.title}</Link> };
const place = (label: string): Column => ({ id: "place", label, sort: "constituency", cell: (r) => (r.place
  ? <><Link prefetch={false} href={`/place/${r.place.code}`} className={link}>{r.place.name}</Link>{r.place.parent && r.place.parent !== r.place.name ? `, ${r.place.parent}` : ""}</>
  : <Link prefetch={false} href={`/o/${r.office.id}`} className={link}>{r.office.title}</Link>) }); // a nominated member has no State
const portfolios: Column = { id: "portfolios", label: t("group.col.portfolios"), cell: (r) => r.holder?.portfolios.join(", ") || na };
const party: Column = { id: "party", label: t("group.col.party"), sort: "party", cell: (r) => r.holder?.party ?? na };
const since: Column = { id: "since", label: t("group.col.since"), sort: "tenure", cell: (r) => (r.holder
  ? <><span className="whitespace-nowrap">{formatDate(r.holder.startDate)}</span>{r.holder.startDateApproximate ? ` (${copy.approximate})` : ""}</> : na) };
const assets: Column = { id: "assets", label: t("group.col.assets"), sort: "assets", cell: (r) => {
  if (!r.assets) return na;
  const text = t("group.assets", { total: RUPEES.format(r.assets.total), year: r.assets.year });
  const href = r.assets.sourceUrl && safeHref(r.assets.sourceUrl);
  return href ? <a href={href} className={link}>{text}</a> : text;
} };
const attendance: Column = { id: "attendance", label: t("group.col.attendance"), sort: "attendance", cell: (r) => (r.attendance
  ? <>{r.attendance.percent}% ({r.attendance.legislature})<ProvenanceLine provenance={r.attendance.provenance} /></> : na) };
const source: Column = { id: "source", label: t("group.col.source"), cell: (r) => <ProvenanceLine provenance={(r.holder ?? r.vacancy)?.provenance ?? null} /> };

/** A column nobody in the group has a value for is left out; the page says so for assets and attendance. */
export function columnsOf(kind: GroupKind, sortKeys: readonly GroupSortKey[], compact = false): Column[] {
  const has = (c: Column) => !c.sort || sortKeys.includes(c.sort);
  const all = kind === "council" ? [name, office, portfolios, party, since] : kind === "offices" ? [place(t("group.col.state")), name, office, party, since]
    : [name, place(t("group.col.constituency")), ...(kind === "party" ? [] : [party]), since];
  if (compact) return all.filter((c) => c !== portfolios && !(kind === "offices" && c === office) && has(c));
  return [...all, assets, attendance, source].filter(has);
}

/**
 * The table of a group (Story 12.8, UX-DR29), on its page and in the Answer Card (`compact`: the card lists its Sources
 * itself). Below `md` each row is a stacked block; the ARIA roles keep it a table for a screen reader.
 */
export function GroupTable({ kind, rows, sortKeys, sort = null, caption, compact = false }: {
  kind: GroupKind; rows: GroupRow[]; sortKeys: readonly GroupSortKey[]; sort?: GroupSort | null; caption: string; compact?: boolean;
}) {
  const columns = columnsOf(kind, sortKeys, compact);
  const sorted = (c: Column) => (c.sort && sort?.replace("-", "") === c.sort
    // The column shows the start date, so the longest time in office is the earliest date.
    ? (sort.startsWith("-") !== (c.sort === "tenure") ? "descending" as const : "ascending" as const) : undefined);
  return (
    <table role="table" className="block w-full border-collapse text-left text-sm tabular-nums md:table">
      <caption className="sr-only">{caption}</caption>
      <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
        <tr role="row">
          {columns.map((c) => <th key={c.id} role="columnheader" scope="col" aria-sort={sorted(c)} className={`border-b border-line px-2 py-2 align-bottom text-ink-muted first:pl-0 ${labelCaps}`}>{c.label}</th>)}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {rows.map((r) => (
          <tr key={r.id} role="row" className="block max-md:surface-clear max-md:mb-3 max-md:rounded-card max-md:p-4 md:table-row md:border-b md:border-line-soft">
            {columns.map((c) => (
              <td key={c.id} role="cell" className="block py-0.5 align-top md:table-cell md:px-2 md:py-2 md:first:pl-0">
                {/* The heading of a stacked cell; the column header already names it to a screen reader. */}
                {c.id !== "source" && <span aria-hidden="true" className="mr-2 text-ink-muted md:hidden">{c.label}:</span>}
                {c.id === "name" ? <span className="inline-block md:block">{c.cell(r)}</span> : c.cell(r)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
