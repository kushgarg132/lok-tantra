import type { FreshnessEntry } from "@/types/observability";
import { badge, badgeWarn, panel, scroll } from "./ui";

const ORDER = { stale: 0, never: 1, aging: 2, fresh: 3 };
const cell = "border-t border-line-soft px-3 py-2 text-left align-top";

function fmtAge(h: number | null): string {
  if (h == null) return "never";
  if (h < 1)    return `${Math.round(h * 60)}m`;
  if (h < 24)   return `${Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
}

export default function FreshnessTable({ entries }: { entries: FreshnessEntry[] }) {
  if (!entries.length) return <p className="m-0 text-ink-muted">No data sources registered yet.</p>;
  return (
    <div className={`${panel} ${scroll}`}>
      <table className="w-full border-collapse text-sm tabular-nums">
        <thead className="text-ink-muted"><tr>{["Source", "Status", "Age", "Fetches", "Last fetched"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr></thead>
        <tbody>
          {[...entries].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9)).map((e) => (
            <tr key={e.source}>
              <td className={cell}><span className="font-semibold">{e.source}</span><span className="block break-all text-ink-muted">{e.url}</span></td>
              <td className={cell}><span className={e.status === "stale" || e.status === "never" ? badgeWarn : badge}>{e.status}</span></td>
              <td className={cell}>{fmtAge(e.ageHours)}</td>
              <td className={cell}>{e.fetchCount.toLocaleString("en-IN")}</td>
              <td className={`${cell} whitespace-nowrap`}>{e.lastFetched ? new Date(e.lastFetched).toLocaleString("en-IN") : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
