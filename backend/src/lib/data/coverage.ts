import { prisma } from "@/lib/db";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";
import { resolvePersonActiveTenure, windowState } from "@/lib/data/tenure-rules";
import type { PositionLayer, PositionTier } from "@/types/provenance";

// Story 8.9 (CV-FR-17): Coverage = Offices with a sourced current holder ÷ (Offices − vacant Offices).

export interface Figures {
  positions: number;
  vacant: number;
  covered: number;
  /** covered ÷ (positions − vacant), not rounded; null when there is nothing to cover. */
  coverage: number | null;
}
export interface CoverageReport {
  generatedAt: string;
  layers: (Figures & { layer: PositionLayer; oldestLastChecked: string | null })[];
  tiers: (Figures & { layer: PositionLayer; tier: PositionTier })[];
  /** `state` is null for Offices of the whole country. */
  states: (Figures & { layer: PositionLayer; tier: PositionTier; state: { code: string; name: string } | null })[];
}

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
  let institutionId: string | undefined;
  if (scope.institution) {
    const i = await prisma.institution.findUnique({ where: { slug: scope.institution }, select: { id: true } });
    if (!i || s.has("Institution", i.id)) return null;
    institutionId = i.id;
  }
  const rows = withSuppression(s, "Position", await prisma.position.findMany({
    where: { institutionId, ...(scope.seatsOnly ? { seatNo: { not: null } } : {}) },
    select: {
      id: true, layer: true, tier: true,
      institution: { select: { id: true, establishedOn: true, abolishedOn: true } },
      jurisdiction: { select: { ...area, parent: { select: { ...area, parent: { select: area } } } } }, // AC → District → State
      tenures: {
        where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] },
        select: { id: true, personId: true, startDate: true, endDate: true, sourceId: true, lastCheckedAt: true },
      },
      vacancies: {
        where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gt: now } }] },
        select: { sourceId: true, lastCheckedAt: true },
      },
    },
  }));

  const layers = new Map<string, Cell & { layer: PositionLayer }>();
  const tiers = new Map<string, Cell & { layer: PositionLayer; tier: PositionTier }>();
  const states = new Map<string, Cell & { layer: PositionLayer; tier: PositionTier; state: { code: string; name: string } | null }>();
  const oldest = new Map<PositionLayer, Date>();
  for (const p of rows) {
    if (s.has("Institution", p.institution.id) || windowState(p.institution, now)) continue;
    const j = p.jurisdiction;
    const st = [j, j?.parent, j?.parent?.parent].find((x) => x?.kind === "STATE") ?? null;
    if (j && (s.has("Jurisdiction", j.id) || (st && s.has("Jurisdiction", st.id)))) continue;
    if (j && ((j.validFrom && j.validFrom > now) || (j.validTo && j.validTo <= now))) continue;

    const { layer, tier } = p;
    const vacant = p.vacancies.some(sourced);
    // The holder the app shows today: a hidden Tenure or Person is not one.
    const holder = resolvePersonActiveTenure(withSuppression(s, "Tenure", p.tenures).filter((t) => !s.has("Person", t.personId)), now);
    const covered = !vacant && !!holder && sourced(holder);
    add(layers, { layer }, vacant, covered);
    add(tiers, { layer, tier }, vacant, covered);
    add(states, { layer, tier, state: st && { code: st.code, name: st.name } }, vacant, covered);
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
