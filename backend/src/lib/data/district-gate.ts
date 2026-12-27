import { prisma } from "@/lib/db";

/** District Offices are listed on their District's page (Story 11.6): lists of Offices, Ask's search by Office and the graph leave them out. */
export const NOT_DISTRICT_OFFICE = { layer: { not: "DISTRICT" } } as const;

// Story 11.3 (V4): who holds a State's District Offices is public only after a sample of them was checked (lib/data/audit-sample.ts).

export type GateDraw = { drawnAt: Date; total: number; correct: number; wrong: number; unverified: number; unchecked: number };
/** 90% or more of the sample is correct. "Could not verify" is not correct: a sample nobody could check does not open a State. */
export const passes = (d: GateDraw) => d.total > 0 && !d.unchecked && d.correct * 10 >= d.total * 9;

/** Per State (Jurisdiction id) its samples, newest first. */
export async function gateDraws(): Promise<Map<string, GateDraw[]>> {
  const rows = await prisma.auditSample.groupBy({ by: ["jurisdictionId", "drawnAt", "verdict"], where: { jurisdictionId: { not: null } }, _count: { _all: true }, orderBy: { drawnAt: "desc" } });
  const out = new Map<string, GateDraw[]>();
  for (const r of rows) {
    const draws = out.get(r.jurisdictionId!) ?? out.set(r.jurisdictionId!, []).get(r.jurisdictionId!)!;
    let d = draws.find((x) => x.drawnAt.getTime() === r.drawnAt.getTime());
    if (!d) draws.push(d = { drawnAt: r.drawnAt, total: 0, correct: 0, wrong: 0, unverified: 0, unchecked: 0 });
    const n = r._count._all;
    d.total += n;
    if (r.verdict === "CORRECT") d.correct += n; else if (r.verdict === "WRONG") d.wrong += n; else if (r.verdict) d.unverified += n; else d.unchecked += n;
  }
  return out;
}

/** The sample that decides: the newest one with every verdict in. A new draw changes nothing until it is checked. */
export const deciding = (draws: GateDraw[] = []) => draws.find((d) => !d.unchecked) ?? null;

async function openStates(): Promise<string[]> {
  return Array.from(await gateDraws()).flatMap(([state, draws]) => { const d = deciding(draws); return d && passes(d) ? [state] : []; });
}

type Office = { layer: string | null; jurisdiction: { parentId: string | null } | null };
/** Tells which of `offices` are District Offices whose holders may not be shown. No query when there is no District Office. */
export async function districtGate(offices: Office[]): Promise<(o: Office) => boolean> {
  const open = new Set(offices.some((o) => o.layer === "DISTRICT") ? await openStates() : []);
  return (o) => o.layer === "DISTRICT" && !(o.jurisdiction?.parentId && open.has(o.jurisdiction.parentId));
}

/** Ids of the people (or of `id` alone) known only as holders of such Offices: no page, list or search may name them yet. */
export async function gatedPeople(id?: string): Promise<string[]> {
  const gated = { position: { layer: "DISTRICT" as const, NOT: { jurisdiction: { parentId: { in: await openStates() } } } } };
  const rows = await prisma.person.findMany({
    where: { id, tenures: { some: gated, every: gated }, candidacies: { none: {} }, lokSabhaTerms: { isEmpty: true }, chamber: null }, select: { id: true },
  });
  return rows.map((p) => p.id);
}
