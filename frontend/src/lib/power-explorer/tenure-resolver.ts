import { resolveActiveTenure, resolveOfficeState, windowState, type ExistenceWindow, type OfficeState } from "@/data/tenure-rules";
import type { GraphNodeData, TenureSummary } from "@/types/power-explorer";

// Client-side Time Travel resolution (Story 3.2, Architecture Decision 2). The rules are the shared ones the
// server's /api/graph/temporal uses (shared/src/data/tenure-rules.ts), so client and server agree by construction.

export const NOT_ESTABLISHED = "not-established" as const;
export type ResolvedTenure = TenureSummary;

type Dated = { positionId: string; startDate: Date; endDate: Date | null; src: TenureSummary };

/** A YYYY-MM-DD date as UTC midnight, the same Date the server builds with `new Date(date)`. */
export const atDay = (ymd: string) => new Date(ymd);

// Parsed and grouped once per tenure array (the store replaces the array on every load), so a scrub tick parses nothing.
const grouped = new WeakMap<TenureSummary[], Map<string, Dated[]>>();
function byPosition(tenures: TenureSummary[]): Map<string, Dated[]> {
  let m = grouped.get(tenures);
  if (!m) {
    m = new Map();
    for (const t of tenures) {
      const d: Dated = { positionId: t.positionId, startDate: atDay(t.startDate), endDate: t.endDate ? atDay(t.endDate) : null, src: t };
      const list = m.get(t.positionId);
      if (list) list.push(d); else m.set(t.positionId, [d]);
    }
    grouped.set(tenures, m);
  }
  return m;
}

/**
 * The 5 temporal rules per position at `date`: the active Tenure, `null` when vacant (rule 3: a gap, or no tenures),
 * or `"not-established"` before the position's earliest Tenure (rule 4). Positions listed in `positionIds` without
 * any Tenure come back as `null`.
 */
export function resolveTenuresAtDate(
  tenures: TenureSummary[], date: Date, positionIds: string[] = [],
): Map<string, ResolvedTenure | null | typeof NOT_ESTABLISHED> {
  const out = new Map<string, ResolvedTenure | null | typeof NOT_ESTABLISHED>();
  for (const id of positionIds) out.set(id, null);
  byPosition(tenures).forEach((list, id) => {
    const r = resolveActiveTenure(list, id, date);
    out.set(id, r === "not-yet-established" ? NOT_ESTABLISHED : r ? r.src : null);
  });
  return out;
}

/** `cache` plus the tenures of `added` it lacks (same position, person and start). Returns `cache` itself when nothing is new, so its parsed groups stay cached. */
export function mergeTenures(cache: TenureSummary[], added: TenureSummary[]): TenureSummary[] {
  const key = (t: TenureSummary) => `${t.positionId}|${t.personId}|${t.startDate}`;
  const seen = new Set(cache.map(key));
  const fresh = added.filter((t) => !seen.has(key(t)) && seen.add(key(t)));
  return fresh.length ? [...cache, ...fresh] : cache;
}

const windows = new WeakMap<GraphNodeData, ExistenceWindow>();
function windowOf(n: GraphNodeData): ExistenceWindow {
  let w = windows.get(n);
  if (!w) {
    w = { establishedOn: n.establishedOn ? atDay(n.establishedOn) : null, abolishedOn: n.abolishedOn ? atDay(n.abolishedOn) : null };
    windows.set(n, w);
  }
  return w;
}

/**
 * Each Office and Institution node's state at `date`, exactly as the server's buildTemporalGraph resolves it:
 * Institutions are "occupied" while they exist; Offices follow resolveOfficeState with their existence window.
 * Person nodes are left out (they have no state of their own on the canvas).
 */
export function resolveNodeStatesAtDate(
  nodes: GraphNodeData[], tenures: TenureSummary[], date: Date,
): Map<string, { state: OfficeState; tenure: ResolvedTenure | null }> {
  const groups = byPosition(tenures);
  const out = new Map<string, { state: OfficeState; tenure: ResolvedTenure | null }>();
  for (const n of nodes) {
    if (n.type === "person") continue;
    const w = windowOf(n);
    if (n.type === "institution") {
      out.set(n.id, { state: windowState(w, date) ?? "occupied", tenure: null });
      continue;
    }
    const pid = n.positionId ?? n.id;
    const r = resolveOfficeState(groups.get(pid) ?? [], pid, date, w);
    out.set(n.id, { state: r.state, tenure: r.tenure?.src ?? null });
  }
  return out;
}
