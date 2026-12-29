"use client";

import { useState, useEffect, useRef } from "react";
import { focusRing } from "@/components/ui/focus";
import { apiFetch } from "@/lib/api/client";
import { errorText } from "./suppression-model";
import { btn, error as errorCls, field, panel } from "./ui";

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  ts:         number;
  level:      LogLevel;
  source:     string;
  msg:        string;
  ctx?:       Record<string, unknown>;
  durationMs?: number;
}

const LEVELS: LogLevel[] = ["debug", "info", "warn", "error"];

export default function LogStream() {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [level,   setLevel]   = useState<LogLevel | "">("");
  const [source,  setSource]  = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  async function fetchLogs() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "150" });
      if (level)  params.set("level",  level);
      if (source) params.set("source", source);
      setEntries((await apiFetch<{ entries?: LogEntry[] }>(`/api/admin/observability/logs?${params}`)).entries ?? []);
      setError(null);
    } catch (e) { setError(errorText(e)); } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchLogs();

  }, [level, source]);

  // Pause auto-refresh after 5 minutes of inactivity (900 log entries/minute is wasteful for idle tabs)
  const INACTIVITY_MS = 5 * 60 * 1000;
  const inactivityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isActive, setIsActive] = useState(true);

  useEffect(() => {
    function resetInactivity() {
      setIsActive(true);
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
      inactivityTimer.current = setTimeout(() => setIsActive(false), INACTIVITY_MS);
    }

    resetInactivity();
    const events = ["mousemove", "keydown", "pointerdown"];
    events.forEach((e) => window.addEventListener(e, resetInactivity, { passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, resetInactivity));
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };

  }, []);

  useEffect(() => {
    if (!autoRefresh || !isActive) return;
    const id = setInterval(fetchLogs, 10_000);
    return () => clearInterval(id);

  }, [autoRefresh, isActive, level, source]);

  useEffect(() => {
    if (autoRefresh && box.current) box.current.scrollTop = box.current.scrollHeight; // the box, never the page
  }, [entries, autoRefresh]);

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={level} onChange={(e) => setLevel(e.target.value as LogLevel | "")} aria-label="Level" className={field}>
          <option value="">All levels</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <input value={source} onChange={(e) => setSource(e.target.value)} aria-label="Filter by source" placeholder="Filter by source" className={`${field} w-44`} />
        <button type="button" onClick={fetchLogs} disabled={loading} className={btn}>Refresh</button>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} className="size-5 accent-accent" />Refresh every 10 seconds</label>
      </div>
      {error && <p role="alert" className={errorCls}>{error}</p>}
      <div ref={box} tabIndex={0} role="region" aria-label="Log entries" className={`${panel} h-96 overflow-auto text-sm ${focusRing}`}>
        {!entries.length ? <p className="m-0 text-ink-muted">{loading ? "Loading…" : "No log entries."}</p> : (
          <ul className="m-0 list-none p-0">
            {entries.map((e, i) => (
              <li key={i} className="flex flex-wrap gap-x-3 border-t border-line-soft py-1 first:border-t-0">
                <span className="tabular-nums text-ink-muted">{new Date(e.ts).toISOString().slice(11, 23)}</span>
                <span className={`w-12 font-semibold ${e.level === "error" || e.level === "warn" ? "text-signal" : "text-ink-muted"}`}>{e.level}</span>
                <span className="text-ink-muted">{e.source}</span>
                <span className="min-w-0 flex-1 basis-60 break-words">{e.msg}{e.durationMs != null ? ` (${e.durationMs} ms)` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="m-0 text-sm text-ink-muted">{entries.length} entries. The server keeps the last 2,000.</p>
    </div>
  );
}
