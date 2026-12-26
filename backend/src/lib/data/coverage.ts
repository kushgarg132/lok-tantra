import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getAccuracy } from "@/lib/data/audit-sample";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { resolvePersonActiveTenure, windowState } from "@/lib/data/tenure-rules";
import { todayInIndia } from "@/lib/services/temporal-graph";
import type { PositionLayer, PositionTier } from "@/types/provenance";
import type { CoverageFigures, CoverageReport, CoverageView } from "@/types/views/coverage";

// Story 8.9 (CV-FR-17): Coverage = Offices with a sourced current holder ÷ (Offices − vacant Offices).

export type { CoverageReport };
type Figures = CoverageFigures;

const LAYERS: PositionLayer[] = ["UNION", "PARLIAMENT", "STATE", "DISTRICT", "LOCAL_BODY"];
/** Same test as buildProvenance (P1): without both, the page shows "not available". */
const sourced = (r: { sourceId: string | null; lastCheckedAt: Date | null }) => !!r.sourceId && !!r.lastCheckedAt;

const area = { id: true, kind: true, code: true, name: true, validFrom: true, validTo: true } as const;

type Cell = { positions: number; vacant: number; covered: number };
function add<K extends object>(cells: Map<string, K & Cell>, key: K, vacant: boolean, covered: boolean) {
  const id = JSON.stringify(key);
  const c = cells.get(id) ?? { ...key, positions: 0, vacant: 0, covered: 0 };
  c.positions++;
  if (vacant) c.vacant++;
  if (covered) c.covered++;
  cells.set(id, c);
}
const figures = <C extends Cell>(c: C): C & Figures => ({ ...c, coverage: c.positions > c.vacant ? c.covered / (c.positions - c.vacant) : null });

/**
 * Coverage per Layer, Layer + Tier and State + Layer + Tier at `now`, optionally for one Institution (slug) or for its
 * seats only (the Speaker's Office is in lok-sabha but is not a seat). Null when the Institution is unknown or hidden.
 */
export async function getCoverage(scope: { institution?: string; seatsOnly?: boolean } = {}, now = new Date()): Promise<CoverageReport | null> {
  const s = await loadSuppressions(["Institution", "Position", "Jurisdiction", "Tenure", "Person"]);
  const day = new Date(todayInIndia(now)); // the dates are whole days, both ends included, as on the graph and profile pages
  let institutionId: string | undefined;
  if (scope.institution) {
    const i = await prisma.institution.findUnique({ where: { slug: scope.institution }, select: { id: true } });
    if (!i || s.has("Institution", i.id)) return null;
    institutionId = i.id;
  }
  const rows = await prisma.position.findMany({
    where: { institutionId, ...(scope.seatsOnly ? { seatNo: { not: null } } : {}) },
    select: {
      id: true, layer: true, tier: true,
      institution: { select: { id: true, establishedOn: true, abolishedOn: true } },
      jurisdiction: { select: { ...area, parent: { select: { ...area, parent: { select: area } } } } }, // AC → District → State
      tenures: {
        where: { startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }] },
        select: { id: true, personId: true, startDate: true, endDate: true, sourceId: true, lastCheckedAt: true },
      },
      vacancies: {
        where: { startsOn: { lte: day }, OR: [{ endsOn: null }, { endsOn: { gt: day } }] },
        select: { sourceId: true, lastCheckedAt: true },
      },
    },
  });

  const layers = new Map<string, Cell & { layer: PositionLayer }>();
  const tiers = new Map<string, Cell & { layer: PositionLayer; tier: PositionTier }>();
  const states = new Map<string, Cell & { layer: PositionLayer; tier: PositionTier; state: { code: string | null; name: string } | null }>();
  const oldest = new Map<PositionLayer, Date>();
  for (const p of rows) {
    // Whole-row hides only: a hidden field of an Office is not shown here, it only sorts the count.
    if (s.has("Position", p.id) || s.has("Institution", p.institution.id) || windowState(p.institution, day)) continue;
    const j = p.jurisdiction;
    const st = [j, j?.parent, j?.parent?.parent].find((x) => x?.kind === "STATE") ?? null;
    if (j && (s.has("Jurisdiction", j.id) || (st && s.has("Jurisdiction", st.id)))) continue;
    if (j && ((j.validFrom && j.validFrom > day) || (j.validTo && j.validTo <= day))) continue;

    const visible = withSuppression(s, "Jurisdiction", st);
    const { layer, tier } = p;
    const vacant = p.vacancies.some(sourced);
    // The holder the app shows today: a hidden Tenure or Person is not one.
    // ponytail: a multi-holder Office (ministers, judges, Story 9.1 D-1) counts once, covered by its latest holder; strength-based coverage when 9.8/9.9 need it.
    const holder = resolvePersonActiveTenure(withSuppression(s, "Tenure", p.tenures).filter((t) => !s.has("Person", t.personId)), day);
    const covered = !vacant && !!holder && sourced(holder);
    add(layers, { layer }, vacant, covered);
    add(tiers, { layer, tier }, vacant, covered);
    add(states, { layer, tier, state: visible && { code: visible.code, name: visible.name } }, vacant, covered);
    if (covered && holder.lastCheckedAt! < (oldest.get(layer) ?? now)) oldest.set(layer, holder.lastCheckedAt!);
  }

  const byLayer = (a: { layer: PositionLayer; tier?: string }, b: { layer: PositionLayer; tier?: string }) =>
    LAYERS.indexOf(a.layer) - LAYERS.indexOf(b.layer) || (a.tier ?? "").localeCompare(b.tier ?? "");
  return {
    generatedAt: now.toISOString(),
    layers: Array.from(layers.values()).map((c) => ({ ...figures(c), oldestLastChecked: oldest.get(c.layer)?.toISOString() ?? null })).sort(byLayer),
    tiers: Array.from(tiers.values()).map(figures).sort(byLayer),
    states: Array.from(states.values()).map(figures).sort((a, b) => (a.state?.code ?? "").localeCompare(b.state?.code ?? "") || byLayer(a, b)),
  };
}

// ── Story 13.1 (D36): daily snapshot ────────────────────────────────────────────────────────────────────────────────

/** Writes today's whole-country report (the worker's daily job). */
export async function saveCoverageSnapshot(now = new Date()): Promise<CoverageReport> {
  const report = (await getCoverage({}, now))!; // no institution scope: never null
  await prisma.coverageSnapshot.create({ data: { takenAt: now, report: report as unknown as Prisma.InputJsonObject } });
  return report;
}

const EMPTY = { generatedAt: null, layers: [], tiers: [], states: [] };

/**
 * The latest snapshot for GET /api/coverage, with the accuracy audit's results (Story 13.2, not part of the snapshot: a
 * verdict shows without waiting for the daily job). A State hidden after the snapshot was taken is dropped at read time (its
 * Offices stay in the Layer and Tier totals until the next snapshot), so a hide does not wait for the daily job.
 */
export async function getCoverageSnapshot(): Promise<CoverageView> {
  const [snap, accuracy] = await Promise.all([
    prisma.coverageSnapshot.findFirst({ orderBy: { takenAt: "desc" }, select: { report: true } }), getAccuracy(),
  ]);
  if (!snap) return { ...EMPTY, accuracy };
  const report = snap.report as unknown as CoverageReport;
  const ids = (await loadSuppressions(["Jurisdiction"])).hidden("Jurisdiction");
  if (!ids.length) return { ...report, accuracy };
  const hidden = new Set((await prisma.jurisdiction.findMany({ where: { id: { in: ids } }, select: { code: true } })).map((j) => j.code));
  return { ...report, accuracy, states: report.states.filter((r) => !(r.state?.code && hidden.has(r.state.code))) };
}
