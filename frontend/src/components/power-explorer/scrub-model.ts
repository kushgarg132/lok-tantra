import type { GraphNodeData, TenureSummary } from "@/types/power-explorer";
import { atDay, resolveNodeStatesAtDate } from "@/lib/power-explorer/tenure-resolver";

// Time Travel scrubber model (Story 3.3): anchored to transition dates (decision-3-1-scrub-performance.md).

/** First date on the track (Independence). */
export const SCRUB_START = "1947-08-15";

export interface Anchor { date: string; approximate: boolean }

/** The day after a YYYY-MM-DD date, in UTC like the resolver. */
export function nextDay(ymd: string): string {
  const d = atDay(ymd);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Dates where some Office or Institution on the canvas changes state, from SCRUB_START to `today`, ascending. */
export function scrubAnchors(nodes: GraphNodeData[], tenures: TenureSummary[], today: string): Anchor[] {
  const approx = new Map<string, boolean>();
  const add = (d: string | null | undefined, approximate = false) => {
    if (!d || d < SCRUB_START || d > today) return;
    approx.set(d, (approx.get(d) ?? false) || approximate);
  };
  add(SCRUB_START);
  add(today);
  for (const t of tenures) {
    add(t.startDate, t.startDateApproximate);
    if (t.endDate) add(nextDay(t.endDate));
  }
  for (const n of nodes) {
    add(n.establishedOn);
    if (n.abolishedOn) add(nextDay(n.abolishedOn));
  }
  return Array.from(approx, ([date, approximate]) => ({ date, approximate })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Index of the last anchor on or before `date` (a date between transitions shows the prior state); 0 if none. */
export function anchorIndexAt(anchors: Anchor[], date: string): number {
  let lo = 0, hi = anchors.length - 1, best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].date <= date) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}

/** Readout text: "≈ 1950" for a year-only (approximate) date, else the date. */
export const scrubLabel = (a: Anchor) => (a.approximate ? `≈ ${a.date.slice(0, 4)}` : a.date);

/** The graph's nodes as the client resolves them at `date`: state and holder fields of Offices and Institutions replaced. */
export function resolveGraphAt(nodes: GraphNodeData[], tenures: TenureSummary[], date: string): GraphNodeData[] {
  const states = resolveNodeStatesAtDate(nodes, tenures, atDay(date));
  return nodes.map((n) => {
    const r = states.get(n.id);
    if (!r) return n;
    const t = r.tenure;
    return {
      ...n,
      state: r.state,
      personId: t?.personId ?? null,
      occupantName: t?.personName ?? null,
      photoUrl: t?.photoUrl ?? null,
      partyAbbreviation: t?.partyAbbreviation ?? null,
      tenureStartDate: t?.startDate ?? null,
      tenureEndDate: t?.endDate ?? null,
      tenureMechanism: t?.mechanism ?? null,
      startDateApproximate: t ? t.startDateApproximate : null,
    };
  });
}

// ── time-rewind (Story 3.4) ──────────────────────────────────────────────────

/** True when both lists hold the same ids (order ignored): the graph's structure did not change. */
export function sameIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

/**
 * Node data after a rewind to `date`, in the current order: server data for the nodes it returned (the depth-2 base),
 * client-resolved data for the rest (nodes expansions added, not in the depth-2 response).
 */
export function rewindNodes(current: GraphNodeData[], server: GraphNodeData[], tenures: TenureSummary[], date: string): GraphNodeData[] {
  const fromServer = new Map(server.map((n) => [n.id, n]));
  const resolved = new Map(resolveGraphAt(current.filter((n) => !fromServer.has(n.id)), tenures, date).map((n) => [n.id, n]));
  return current.map((n) => fromServer.get(n.id) ?? resolved.get(n.id) ?? n);
}

/**
 * Focused-anchor rule (UX-DR16): the focus stays on its Office or position through a rewind. A focused Person node
 * hands the focus to the Office that Person holds at the new date. A focus no longer on the canvas falls back to the root.
 */
export function rewindFocus(focusedId: string | null, rootId: string | null, nodes: GraphNodeData[], prev: GraphNodeData[] = nodes): string | null {
  const kept = nodes.find((n) => n.id === focusedId);
  if (kept && kept.type !== "person") return kept.id;
  // A focused Person (still present or gone at the new date) hands focus to the Office they hold there.
  const person = kept ?? prev.find((n) => n.id === focusedId && n.type === "person");
  if (!person) return rootId;
  const personId = person.personId ?? person.id;
  return nodes.find((n) => n.type !== "person" && n.personId === personId)?.id ?? (kept ? kept.id : rootId);
}

/**
 * Story 3.5 (AC 3): ids of nodes the server shows differently from the client resolution the canvas showed (holder, state
 * or party). Party by abbreviation: slots are assigned at draw time. Nodes in only one list are not corrections.
 */
export function corrections(shown: GraphNodeData[], server: GraphNodeData[]): string[] {
  const was = new Map(shown.map((n) => [n.id, n]));
  return server.filter((n) => {
    const a = was.get(n.id);
    return !!a && (a.state !== n.state || a.personId !== n.personId || a.partyAbbreviation !== n.partyAbbreviation
      // Same holder, another term: the card's "since" year changes (3.5 review).
      || a.tenureStartDate !== n.tenureStartDate || a.startDateApproximate !== n.startDateApproximate);
  }).map((n) => n.id);
}

type DateState = { scrubDate: string | null; unverifiedDate: string | null; loadedDate: string | null; activeDate: string };
/**
 * The date the canvas draws and whether it comes from the client (Story 3.5): a scrub, or a release the server has not
 * confirmed; else the loaded graph. The provenance line on every card prints this date (AC 6).
 */
export function canvasDate(s: DateState): { date: string; client: boolean } {
  const client = s.scrubDate ?? s.unverifiedDate;
  return { date: client ?? s.loadedDate ?? s.activeDate, client: client !== null };
}

/** Whether a card's occupant, state or party chip changed: only those cards cross-fade. */
export const occupantChanged = (
  a: Pick<GraphNodeData, "state" | "personId" | "partyTagSlot">,
  b: Pick<GraphNodeData, "state" | "personId" | "partyTagSlot">,
) => a.state !== b.state || a.personId !== b.personId || a.partyTagSlot !== b.partyTagSlot;
