"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { focusRing } from "@/components/ui/focus";
import { apiFetch } from "@/lib/api/client";
import { Stats } from "./Stats";
import { errorText } from "./suppression-model";
import { badge, badgeWarn, btn, danger, error as errorCls, field, panel, primary, scroll } from "./ui";

type FlagStatus = "PENDING" | "REVIEWING" | "RESOLVED_VALID" | "RESOLVED_INVALID" | "ESCALATED";

interface Flag {
  id:            string;
  contentType:   string;
  contentId:     string;
  reason:        string;
  details:       string | null;
  status:        FlagStatus;
  contentSnippet: string | null;
  ipAddress:     string | null;
  createdAt:     string;
  user:          { name: string | null; email: string; role: string } | null;
}

const REASON_LABELS: Record<string, string> = {
  INACCURATE:         "Inaccurate",
  POLITICALLY_BIASED: "Politically biased",
  MISLEADING:         "Misleading",
  MISSING_SOURCE:     "Missing source",
  OUTDATED:           "Outdated",
  INAPPROPRIATE:      "Inappropriate",
  OTHER:              "Other",
};
const STATUS_LABELS: Record<FlagStatus, string> = { PENDING: "Pending", REVIEWING: "Reviewing", RESOLVED_VALID: "Valid", RESOLVED_INVALID: "Invalid", ESCALATED: "Escalated" };

interface TableProps {
  flags: Flag[]; selected: string | null; note: string; working: boolean; error: string | null;
  onSelect: (id: string | null) => void; onNote: (note: string) => void; onResolve: (id: string, status: FlagStatus) => void;
}

const cell = "border-t border-line-soft px-3 py-2 text-left align-top";

export function FlagTable({ flags, selected, note, working, error, onSelect, onNote, onResolve }: TableProps) {
  return (
    <div className={`${panel} ${scroll}`}>
      <table className="w-full border-collapse text-sm">
        <thead className="text-ink-muted">
          <tr>{["Content", "Reason", "Reporter", "Status"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody>
          {flags.map((f) => (
            <Fragment key={f.id}>
              <tr>
                <td className={cell}>
                  <button type="button" aria-expanded={selected === f.id} onClick={() => onSelect(selected === f.id ? null : f.id)}
                    className={`min-h-11 cursor-pointer text-left font-semibold text-accent underline underline-offset-4 ${focusRing}`}>{f.contentType} <span className="break-all font-normal">{f.contentId}</span></button>
                </td>
                <td className={cell}>{REASON_LABELS[f.reason] ?? f.reason}</td>
                <td className={cell}>{f.user ? (f.user.name ?? f.user.email) : "Anonymous"}</td>
                <td className={cell}><span className={f.status === "PENDING" || f.status === "ESCALATED" ? badgeWarn : badge}>{STATUS_LABELS[f.status] ?? f.status}</span></td>
              </tr>
              {selected === f.id && (
                <tr>
                  <td colSpan={4} className="bg-chip px-3 py-4"><div className="grid grid-cols-1 gap-3">
                    {f.contentSnippet && <blockquote className="m-0 border-l-2 border-line pl-3 text-ink-muted">{f.contentSnippet}</blockquote>}
                    {f.details && <p className="m-0"><strong>Reporter note:</strong> {f.details}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      <input value={note} onChange={(e) => onNote(e.target.value)} aria-label="Review note (optional)" placeholder="Review note (optional)" className={`${field} min-w-48 flex-1`} />
                      <button type="button" onClick={() => onResolve(f.id, "RESOLVED_VALID")} disabled={working} className={primary}>Valid</button>
                      <button type="button" onClick={() => onResolve(f.id, "RESOLVED_INVALID")} disabled={working} className={btn}>Invalid</button>
                      <button type="button" onClick={() => onResolve(f.id, "ESCALATED")} disabled={working} className={danger}>Escalate</button>
                    </div>
                    {error && <p role="alert" className={errorCls}>{error}</p>}
                  </div></td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ModerationQueue() {
  const [flags,   setFlags]   = useState<Flag[] | null>(null);
  const [stats,   setStats]   = useState<Record<string, number> | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [note,    setNote]    = useState("");
  const [working, setWorking] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error,   setError]   = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [f, s] = await Promise.all([apiFetch<{ flags?: Flag[] }>("/api/moderation/queue?limit=100"), apiFetch<Record<string, number>>("/api/moderation/queue?view=stats")]);
      setFlags(f.flags ?? []); setStats(s); setLoadError(null);
    } catch (e) { setLoadError(errorText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function resolve(flagId: string, status: FlagStatus) {
    setWorking(true); setError(null);
    try {
      await apiFetch("/api/moderation/queue", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ flagId, status, note }) });
      setSelected(null); setNote("");
      await load();
    } catch (e) { setError(errorText(e)); } finally { setWorking(false); }
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      {loadError && <p role="alert" className={errorCls}>{loadError}</p>}
      {stats && (
        <Stats items={[
          { label: "Total", value: stats.total ?? 0 }, { label: "Pending", value: stats.pending ?? 0, warn: (stats.pending ?? 0) > 0 }, { label: "Reviewing", value: stats.reviewing ?? 0 },
          { label: "Valid", value: stats.resolvedValid ?? 0 }, { label: "Invalid", value: stats.resolvedInvalid ?? 0 }, { label: "Escalated", value: stats.escalated ?? 0, warn: (stats.escalated ?? 0) > 0 },
        ]} />
      )}
      {!flags ? !loadError && <p className="m-0 text-ink-muted">Loading…</p> : !flags.length ? <p className="m-0 text-ink-muted">No pending flags.</p> : (
        <FlagTable flags={flags} selected={selected} note={note} working={working} error={error} onSelect={(id) => { setSelected(id); setNote(""); setError(null); }} onNote={setNote} onResolve={resolve} />
      )}
    </div>
  );
}
