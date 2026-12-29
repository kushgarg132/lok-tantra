"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { Stats } from "./Stats";
import { errorText } from "./suppression-model";
import { timeAgo } from "./time";
import { badge, badgeWarn, btn, error as errorCls, field, panel, scroll } from "./ui";

interface AuditEntry {
  id:         string;
  action:     string;
  resource:   string | null;
  resourceId: string | null;
  result:     string;
  createdAt:  string;
  user:       { name: string | null; email: string } | null;
}

const cell = "border-t border-line-soft px-3 py-2 text-left align-top";

export function AuditLogTable({ logs }: { logs: AuditEntry[] }) {
  if (!logs.length) return <p className="m-0 text-ink-muted">No entries.</p>;
  return (
    <div className={`${panel} max-h-[32rem] overflow-auto`} tabIndex={0} role="region" aria-label="Audit log entries">
      <table className="w-full border-collapse text-sm">
        <thead className="text-ink-muted">
          <tr>{["Action", "User", "Resource", "Result", "When"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id}>
              <td className={cell}>{l.action}</td>
              <td className={cell}>{l.user ? (l.user.name ?? l.user.email) : "Anonymous"}</td>
              <td className={cell}>{l.resource ? `${l.resource}${l.resourceId ? `:${l.resourceId.slice(0, 8)}` : ""}` : "—"}</td>
              <td className={cell}><span className={l.result === "success" ? badge : badgeWarn}>{l.result}</span></td>
              <td className={`${cell} whitespace-nowrap`}>{timeAgo(l.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AuditLogViewer() {
  const [logs,   setLogs]   = useState<AuditEntry[] | null>(null);
  const [total,  setTotal]  = useState(0);
  const [filter, setFilter] = useState({ action: "", result: "", resource: "" });
  const [stats,  setStats]  = useState<{ total: number; byResult: Record<string, number> } | null>(null);
  const [error,  setError]  = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const n = ++latest.current; // a later filter wins
    const params = new URLSearchParams({ limit: "100" });
    for (const [k, v] of Object.entries(filter)) if (v) params.set(k, v);
    try {
      const [l, s] = await Promise.all([
        apiFetch<{ logs?: AuditEntry[]; total?: number }>(`/api/admin/audit?${params}`),
        apiFetch<{ total: number; byResult: Record<string, number> }>("/api/admin/audit?view=stats"),
      ]);
      if (n !== latest.current) return;
      setLogs(l.logs ?? []); setTotal(l.total ?? 0); setStats(s); setError(null);
    } catch (e) { if (n === latest.current) setError(errorText(e)); }
  }, [filter]);
  useEffect(() => { void load(); }, [load]);

  const set = (k: keyof typeof filter) => (e: { target: { value: string } }) => setFilter((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div className="grid grid-cols-1 gap-6">
      {stats && <Stats items={[{ label: "Events in 7 days", value: stats.total.toLocaleString("en-IN") }, ...Object.entries(stats.byResult ?? {}).map(([r, n]) => ({ label: r[0].toUpperCase() + r.slice(1), value: n.toLocaleString("en-IN"), warn: r !== "success" && n > 0 }))]} />}
      <div className="flex flex-wrap items-center gap-2">
        <input value={filter.action} onChange={set("action")} aria-label="Filter by action" placeholder="Filter by action" className={`${field} w-44`} />
        <select value={filter.result} onChange={set("result")} aria-label="Result" className={field}>
          <option value="">All results</option>
          <option value="success">Success</option>
          <option value="failure">Failure</option>
          <option value="blocked">Blocked</option>
        </select>
        <input value={filter.resource} onChange={set("resource")} aria-label="Filter by resource" placeholder="Filter by resource" className={`${field} w-44`} />
        <button type="button" onClick={load} className={btn}>Refresh</button>
        <span className="text-sm text-ink-muted">{total.toLocaleString("en-IN")} events</span>
      </div>
      {error && <p role="alert" className={errorCls}>{error}</p>}
      {logs ? <AuditLogTable logs={logs} /> : !error && <p className="m-0 text-ink-muted">Loading…</p>}
    </div>
  );
}
