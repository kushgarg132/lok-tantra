import { prisma } from "@/lib/db";
import { ADAPTERS } from "@/lib/updater/adapters";
import { permissionLock } from "@/lib/updater/permission";
import type { SourceAdapter } from "@/lib/updater/types";

// Feed health (Story 13.3, D39): what the alert engine's feed rules read from UpdateRun and AlertEvent.

/** Open alert of a run whose proposals broke the adapter's strict schema; written by the worker, resolved by its next good run. */
export const SCHEMA_RULE = "updater.schema-mismatch";

const MIN = 60_000;
const WEEK_MIN = 7 * 24 * 60;

function field(spec: string, lo: number, hi: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of spec.split(",")) {
    const m = /^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part); // *, n, a-b, each with an optional /step
    if (!m) return null;
    const step = m[4] ? Number(m[4]) : 1;
    const a = m[1] ? lo : Number(m[2]);
    const b = m[1] ? hi : m[3] ? Number(m[3]) : m[4] ? hi : a; // "5/15" = from 5 to the end
    if (a < lo || b > hi || a > b || step < 1) return null;
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}

const gaps = new Map<string, number | null>();
/**
 * Longest wait between two fires of a 5-field cron pattern, in ms; null when not understood.
 * shortcut: day-of-month and month must be `*` (every adapter cadence is daily, hourly or weekly); extend when one is monthly.
 */
export function cronMaxGapMs(pattern: string): number | null {
  if (gaps.has(pattern)) return gaps.get(pattern)!;
  const f = pattern.trim().split(/\s+/);
  let gap: number | null = null;
  if (f.length === 5 && f[2] === "*" && f[3] === "*") {
    const [min, hour, dow] = [field(f[0], 0, 59), field(f[1], 0, 23), field(f[4], 0, 7)];
    if (min && hour && dow) {
      if (dow.has(7)) dow.add(0);
      let prev = -1, first = -1, max = 0;
      for (let t = 0; t < WEEK_MIN; t++) { // minute t of a week starting Sunday 00:00
        if (!min.has(t % 60) || !hour.has(Math.floor(t / 60) % 24) || !dow.has(Math.floor(t / 1440))) continue;
        if (prev >= 0) max = Math.max(max, t - prev); else first = t;
        prev = t;
      }
      if (prev >= 0) gap = Math.max(max, first + WEEK_MIN - prev) * MIN; // wrap into next week
    }
  }
  gaps.set(pattern, gap);
  return gap;
}

/** Adapters that run on a schedule: import-only and manual-only ones are never silent. */
const scheduled = (adapters: readonly SourceAdapter[]) => adapters.filter((a) => !a.importOnly && !a.manualOnly);

/** Latest UpdateRun per adapter (`distinct` keeps one row per source in Postgres; the reduce makes it order-proof). */
async function latestRuns(sources: string[], trigger?: string) {
  const rows = await prisma.updateRun.findMany({
    where: { source: { in: sources }, ...(trigger ? { trigger } : {}) },
    distinct: ["source"], orderBy: { startedAt: "desc" }, select: { source: true, status: true, startedAt: true },
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.source) || latest.get(r.source)!.startedAt < r.startedAt) latest.set(r.source, r);
  return latest;
}

/** Adapters with an open schema-mismatch alert. */
export async function schemaMismatches(): Promise<string[]> {
  const open = await prisma.alertEvent.findMany({ where: { rule: SCHEMA_RULE, resolvedAt: null }, select: { context: true } });
  return Array.from(new Set(open.map((a) => (a.context as { adapterId?: string } | null)?.adapterId).filter((x): x is string => !!x))).sort();
}

/** Adapters whose latest run failed, a schema mismatch excepted (it has its own alert). */
export async function failedFeeds(adapters: readonly SourceAdapter[] = ADAPTERS): Promise<string[]> {
  const [latest, schema] = await Promise.all([latestRuns(adapters.map((a) => a.id)), schemaMismatches()]);
  return Array.from(latest.values()).filter((r) => r.status === "failed" && !schema.includes(r.source)).map((r) => r.source).sort();
}

/** Adapters with a held run waiting in review. */
export async function heldFeeds(adapters: readonly SourceAdapter[] = ADAPTERS): Promise<string[]> {
  const rows = await prisma.updateRun.findMany({ where: { source: { in: adapters.map((a) => a.id) }, status: "held" }, distinct: ["source"], select: { source: true } });
  return Array.from(new Set(rows.map((r) => r.source))).sort();
}

export interface SilentFeed { adapterId: string; lastRunAt: string; cadence: string }

/**
 * Scheduled adapters whose last scheduled run started more than twice the cadence's longest gap ago. An adapter that never
 * ran has no anchor and is skipped; one locked for permission (Story 5.6) never runs, so it is skipped too.
 */
export async function silentFeeds(now = new Date(), adapters: readonly SourceAdapter[] = ADAPTERS): Promise<SilentFeed[]> {
  const list = scheduled(adapters);
  const latest = await latestRuns(list.map((a) => a.id), "schedule");
  const out: SilentFeed[] = [];
  for (const a of list) {
    const run = latest.get(a.id);
    const gap = cronMaxGapMs(a.cadence);
    if (!run || gap == null || now.getTime() - run.startedAt.getTime() <= 2 * gap) continue;
    if (a.due && !(await a.due())) continue; // Story 10.7: no Election is counting
    if (a.requiresPermission && (await permissionLock(a.id))) continue;
    out.push({ adapterId: a.id, lastRunAt: run.startedAt.toISOString(), cadence: a.cadence });
  }
  return out;
}
