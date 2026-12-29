"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { focusRing } from "@/components/ui/focus";
import { apiFetch } from "@/lib/api/client";
import QueueHealthCard from "./QueueHealthCard";
import ScraperHealthGrid from "./ScraperHealthGrid";
import AlertList from "./AlertList";
import FreshnessTable from "./FreshnessTable";
import LogStream from "./LogStream";
import { Stats } from "./Stats";
import { errorText } from "./suppression-model";
import { badge, badgeWarn, btn, error as errorCls, h2, link, panel } from "./ui";
import type { ScraperHealth, FreshnessEntry, AlertEvaluation, AlertEvent } from "@/types/observability";

type QueueName = "api-fetch" | "source-sync" | "image-ingest";
type TabId = "queues" | "scrapers" | "alerts" | "freshness" | "logs";

interface DashboardData {
  ts:           number;
  scraperHealth: ScraperHealth[];
  freshness:    FreshnessEntry[];
  alerts:       AlertEvaluation[];
  queueDepths:  Record<QueueName, Record<string, number>>;
  counters:     Record<string, number>;
}

interface Diagnostics { overall: string; ts: number; checks?: { name: string; status: string; message: string; latencyMs?: number | null }[] }

const TABS: { id: TabId; label: string }[] = [
  { id: "queues",   label: "Queues"   },
  { id: "scrapers", label: "Scrapers" },
  { id: "alerts",   label: "Alerts"   },
  { id: "freshness",label: "Freshness"},
  { id: "logs",     label: "Logs"     },
];

const QUEUE_NAMES: QueueName[] = ["api-fetch", "source-sync", "image-ingest"];

export default function ObservabilityDashboard() {
  const [data,     setData]     = useState<DashboardData | null>(null);
  const [tab,      setTab]      = useState<TabId>("queues");
  const [actLoading, setActLoading] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [alertHistory, setAlertHistory] = useState<AlertEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [diagStatus, setDiagStatus] = useState<"idle" | "running" | "done">("idle");
  const [diagResult, setDiagResult] = useState<Diagnostics | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setData(await apiFetch<DashboardData>("/api/admin/observability"));
      setLastRefresh(new Date()); setError(null);
    } catch (e) { setError(errorText(e)); } // the last figures stay, with their time
  }, []);

  const fetchAlerts = useCallback(async () => {
    try {
      setAlertHistory((await apiFetch<{ history?: AlertEvent[] }>("/api/admin/observability/alerts")).history ?? []);
    } catch (e) { setError(errorText(e)); }
  }, []);

  // Pause polling after 5 minutes of inactivity to avoid ~2,880 req/day per idle tab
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
    const events = ["mousemove", "keydown", "pointerdown", "visibilitychange"];
    events.forEach((e) => window.addEventListener(e, resetInactivity, { passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, resetInactivity));
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };

  }, []);

  useEffect(() => {
    fetchData();
    fetchAlerts();
    if (!isActive) return;
    const id = setInterval(fetchData, 30_000);
    return () => clearInterval(id);
  }, [fetchData, fetchAlerts, isActive]);

  async function recoveryAction(action: string, queue?: QueueName) {
    setActLoading(true);
    try {
      await apiFetch("/api/admin/observability/recovery", {
        method:  "POST",
        headers: { "content-type": "application/json" },
        body:    JSON.stringify({ action, queue }),
      });
      await fetchData();
    } catch (e) { setError(errorText(e)); } finally {
      setActLoading(false);
    }
  }

  async function runDiagnostics() {
    setDiagStatus("running");
    try {
      setDiagResult(await apiFetch<Diagnostics>("/api/admin/observability/diagnostics"));
      setDiagStatus("done");
    } catch (e) {
      setError(errorText(e));
      setDiagStatus("idle");
    }
  }

  const activeAlerts = (data?.alerts ?? []).filter((a) => a.fired);
  const critCount    = activeAlerts.filter((a) => a.rule.severity === "critical").length;
  const warnCount    = activeAlerts.filter((a) => a.rule.severity === "warning").length;

  const failedJobs   = QUEUE_NAMES.reduce((n, q) => n + (data?.queueDepths[q]?.failed ?? 0), 0);
  const overallLabel =
    critCount > 0 ? `${critCount} critical` :
    warnCount > 0 ? `${warnCount} warning`  :
    activeAlerts.length ? `${activeAlerts.length} to note` :
    "All clear";

  return (
    <div className="grid grid-cols-1 gap-8">
      <div className="flex flex-wrap items-center gap-3">
        <span className={critCount || warnCount ? badgeWarn : badge}>{data ? overallLabel : "Loading…"}</span>
        <button type="button" onClick={fetchData} className={btn}>Refresh</button>
        <a href="/api/admin/queues" target="_blank" rel="noreferrer" className={`inline-flex min-h-11 items-center ${link}`}>Bull Board<span className="sr-only"> (opens a new tab)</span></a>
        <span className="text-sm text-ink-muted">{lastRefresh ? `Updated ${lastRefresh.toLocaleTimeString("en-IN")}. ` : ""}Refreshes every 30 seconds while you are here.</span>
      </div>
      {error && <p role="alert" className={errorCls}>{error}</p>}
      {data && (
        <Stats items={[
          { label: `Failed jobs in ${QUEUE_NAMES.length} queues`, value: failedJobs, warn: failedJobs > 0 },
          { label: "Scrapers healthy", value: `${data.scraperHealth.filter((h) => h.status === "healthy").length}/${data.scraperHealth.length}` },
          { label: "Active alerts", value: activeAlerts.length, warn: activeAlerts.length > 0 },
          { label: "Sources fresh", value: `${data.freshness.filter((f) => f.status === "fresh").length}/${data.freshness.length}` },
        ]} />
      )}
      <div>
        <div className="mb-6 flex flex-wrap gap-1" role="group" aria-label="Show">
          {TABS.map((x) => (
            <button key={x.id} type="button" aria-pressed={tab === x.id} onClick={() => setTab(x.id)}
              className={`min-h-11 cursor-pointer rounded-full border px-4 text-sm font-semibold ${focusRing} ${tab === x.id ? "border-accent text-ink" : "border-line text-ink-muted"}`}>
              {x.label}{x.id === "alerts" && activeAlerts.length > 0 ? ` (${activeAlerts.length})` : ""}
            </button>
          ))}
        </div>
        <h2 className="sr-only">{TABS.find((x) => x.id === tab)?.label}</h2>
        {tab === "logs" ? <LogStream /> : !data ? !error && <p className="m-0 text-ink-muted">Loading…</p> : (
          <>
            {tab === "queues" && (
              <div className="grid grid-cols-1 gap-4">
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {QUEUE_NAMES.map((q) => <QueueHealthCard key={q} name={q} counts={data.queueDepths[q] ?? {}} loading={actLoading} onRequeue={() => recoveryAction("requeue", q)} onDrain={() => recoveryAction("drain", q)} />)}
                </div>
                <button type="button" onClick={() => recoveryAction("requeue-all")} disabled={actLoading} className={btn}>{actLoading ? "Working…" : "Requeue all failed"}</button>
              </div>
            )}
            {tab === "scrapers" && <ScraperHealthGrid health={data.scraperHealth} onRefresh={fetchData} />}
            {tab === "alerts" && <AlertList active={activeAlerts} history={alertHistory} />}
            {tab === "freshness" && <FreshnessTable entries={data.freshness} />}
          </>
        )}
      </div>
      <section aria-labelledby="diag" className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="diag" className={h2}>System check</h2>
          <button type="button" onClick={runDiagnostics} disabled={diagStatus === "running"} className={btn}>{diagStatus === "running" ? "Running…" : "Run checks"}</button>
        </div>
        {diagResult && (
          <div role="status" className="mt-4 text-sm">
            <p className="m-0 mb-2"><span className={diagResult.overall === "healthy" ? badge : badgeWarn}>{diagResult.overall}</span> <span className="text-ink-muted">{new Date(diagResult.ts).toLocaleTimeString("en-IN")}</span></p>
            <ul className="m-0 list-none p-0">
              {diagResult.checks?.map((c) => (
                <li key={c.name} className="grid gap-x-4 border-t border-line-soft py-2 sm:grid-cols-[10rem_4rem_minmax(0,1fr)]">
                  <span className="font-semibold">{c.name}</span><span className={c.status === "ok" ? undefined : "font-semibold text-signal"}>{c.status}</span>
                  <span className="break-words text-ink-muted">{c.message}{c.latencyMs != null ? ` (${c.latencyMs} ms)` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
