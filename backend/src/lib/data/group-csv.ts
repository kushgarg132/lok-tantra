import { copy } from "@shared/copy";
import type { Provenance } from "@/types/provenance";
import type { GroupRow, GroupView } from "@/types/views/group";

// CSV of a group (Story 12.9): the rows of getGroup, so what is hidden there is hidden here, and no declared case (P6).

export const CSV_MAX_ROWS = 5000;

const day = (iso: string | null | undefined) => iso?.slice(0, 10) ?? "";
const src = (p: Provenance | null | undefined) => p?.source.publisher ?? "";
const facts = (r: GroupRow) => (r.holder ?? r.vacancy)?.provenance;
const checked = (r: GroupRow) => ((r.holder ?? r.vacancy)?.stale ? " (not checked recently)" : "");

const COLUMNS: [string, (r: GroupRow) => string | number][] = [
  ["Name", (r) => r.holder?.person.name ?? ""],
  ["Status", (r) => (r.holder ? `in office${checked(r)}` : r.vacancy ? `vacant since ${r.vacancy.since}${checked(r)}` : copy.notAvailable)],
  ["Office", (r) => r.office.title],
  ["Constituency or State", (r) => r.place?.name ?? ""],
  ["State", (r) => r.place?.parent ?? ""],
  ["Party", (r) => r.holder?.party ?? ""],
  ["Portfolios", (r) => r.holder?.portfolios.join("; ") ?? ""],
  ["In office since", (r) => day(r.holder?.startDate)],
  ["Start date approximate", (r) => (r.holder ? (r.holder.startDateApproximate ? "yes" : "no") : "")],
  ["Source", (r) => src(facts(r)) || copy.notAvailable],
  ["Source link", (r) => facts(r)?.source.url ?? ""],
  ["Source licence", (r) => facts(r)?.source.licence ?? ""],
  ["Source updated", (r) => day(facts(r)?.sourceUpdated)],
  ["We checked", (r) => day(facts(r)?.lastChecked)],
  ["Declared assets (INR)", (r) => r.assets?.total ?? ""],
  ["Affidavit year", (r) => r.assets?.year ?? ""],
  ["Affidavit link", (r) => r.assets?.sourceUrl ?? ""],
  ["Attendance (%)", (r) => r.attendance?.percent ?? ""],
  ["Attendance House", (r) => r.attendance?.legislature ?? ""],
  ["Attendance source", (r) => src(r.attendance?.provenance)],
  ["Attendance source link", (r) => r.attendance?.provenance?.source.url ?? ""],
];

/** A spreadsheet runs a cell that starts with = + - @ (or a tab or line break before one) as a formula: a quote in front makes it text. */
export function csvCell(v: string | number): string {
  const s = typeof v === "string" && /^\s*[=+\-@]|^[\t\r\n]/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const line = (cells: (string | number)[]) => `${cells.map(csvCell).join(",")}\r\n`;

/** Line by line, for a stream. The byte order mark makes Excel read UTF-8. */
export function* groupCsv(g: Pick<GroupView, "data" | "total">): Generator<string> {
  yield `\uFEFF${line(COLUMNS.map(([label]) => label))}`;
  for (const r of g.data) yield line(COLUMNS.map(([, value]) => value(r)));
  if (g.total > g.data.length) yield line([`Note: only the first ${g.data.length} of ${g.total} rows are in this file.`]);
}
