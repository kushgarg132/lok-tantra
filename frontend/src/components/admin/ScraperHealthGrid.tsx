"use client";

import { useState } from "react";
import type { ScraperHealth } from "@/types/observability";
import { apiFetch } from "@/lib/api/client";
import { errorText } from "./suppression-model";
import { badge, badgeWarn, btn, error as errorCls, panel } from "./ui";

const SOURCE_LABELS: Record<string, string> = {
  ADR_MYNETA:   "ADR / MyNeta",
  ECI_PORTAL:   "ECI Portal",
  PRS_INDIA:    "PRS India",
  SUPREME_COURT:"Supreme Court",
  INDIA_CODE_API: "India Code API",
  IMAGE_INGEST: "Image Ingest",
  WIKIDATA:     "Wikidata",
  SANSAD:       "Parliament (sansad.in)",
};

function fmt(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

function fmtAge(date: string | null): string {
  if (!date) return "never";
  const h = (Date.now() - new Date(date).getTime()) / 3600000;
  if (h < 1)  return `${Math.round(h * 60)}m ago`;
  if (h < 24) return `${Math.round(h)}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

interface Props {
  health:    ScraperHealth[];
  onRefresh?: () => void;
}

export default function ScraperHealthGrid({ health, onRefresh }: Props) {
  const [runningSource, setRunningSource] = useState<string | null>(null);
  const [queued,        setQueued]        = useState<Set<string>>(new Set());

  const [error, setError] = useState<{ source: string; text: string } | null>(null);

  async function triggerRun(source: string) {
    setRunningSource(source); setError(null);
    try {
      await apiFetch(`/api/admin/scrapers/${source}/run`, { method: "POST" });
      setQueued((prev) => new Set(prev).add(source));
      onRefresh?.();
    } catch (e) { setError({ source, text: errorText(e) }); } finally {
      setRunningSource(null);
    }
  }

  if (!health.length) return <p className="m-0 text-ink-muted">No run on record yet. Start a job to see its health.</p>;

  return (
    <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
      {health.map((h) => (
        <li key={h.source} className={`${panel} flex flex-col gap-3`}>
          <h3 className="m-0 flex flex-wrap items-center justify-between gap-2 text-base font-semibold">{SOURCE_LABELS[h.source] ?? h.source}<span className={h.status === "degraded" || h.status === "down" ? badgeWarn : badge}>{h.status}</span></h3>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums [&_dd]:m-0 [&_dd]:text-right [&_dt]:text-ink-muted">
            <dt>Last success</dt><dd>{fmtAge(h.lastSuccess)}</dd>
            <dt>Success rate</dt><dd className={h.successRate < 0.9 ? "font-semibold text-signal" : undefined}>{(h.successRate * 100).toFixed(0)}%</dd>
            <dt>Average duration</dt><dd>{h.avgDurationMs > 0 ? fmt(h.avgDurationMs) : "—"}</dd>
            <dt>Runs in 24 hours</dt><dd>{h.runsLast24h}</dd>
            {h.consecutiveFailures > 0 && <><dt>Failures in a row</dt><dd className="font-semibold text-signal">{h.consecutiveFailures}</dd></>}
          </dl>
          {h.lastError && <p className="m-0 break-words text-sm text-signal">Last error: {h.lastError.message ?? "unknown"}</p>}
          <button type="button" onClick={() => triggerRun(h.source)} disabled={runningSource === h.source} className={`${btn} mt-auto self-start`}>
            {runningSource === h.source ? "Queuing…" : queued.has(h.source) ? "Queued. Run again" : "Run"}<span className="sr-only"> {SOURCE_LABELS[h.source] ?? h.source}</span>
          </button>
          {error?.source === h.source && <p role="alert" className={errorCls}>{error.text}</p>}
        </li>
      ))}
    </ul>
  );
}
