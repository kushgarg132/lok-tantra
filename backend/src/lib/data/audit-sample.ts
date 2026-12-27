import { Prisma, type AuditSample } from "@prisma/client";
import { prisma } from "@/lib/db";
import { deciding, districtGate, gateDraws, passes } from "@/lib/data/district-gate";
import { buildProvenance } from "@/lib/data/provenance";
import { loadSuppressions, withSuppression, type FactEntity, type Suppressions } from "@/lib/data/suppression";
import { randomSample } from "@/lib/random";
import { todayInIndia } from "@/lib/services/temporal-graph";
import { freshness } from "@shared/freshness";
import type { AuditSampleList, AuditSampleRow, AuditVerdict, AuditVerdictInput, DistrictGate } from "@/types/audit-sample";
import type { PositionLayer } from "@/types/provenance";
import type { AccuracyResult } from "@/types/views/coverage";

// Story 13.2 (CV-NFR-2, V4): each month 30 current Office Holders per Layer are checked against a second Source.

const AUDIT_SIZE = 30;
const ENTITIES: FactEntity[] = ["Person", "Tenure", "Position", "Institution", "Jurisdiction"];
const SOURCE = { id: true, name: true, publisher: true, url: true, licence: true, permissionStatus: true } as const;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

type OfficeIds = { id: string; institutionId: string; jurisdictionId: string | null };
const OFFICE_IDS = { id: true, institutionId: true, jurisdictionId: true } as const;
const officeHidden = (s: Suppressions, p: OfficeIds) =>
  s.has("Position", p.id) || s.has("Institution", p.institutionId) || (!!p.jurisdictionId && s.has("Jurisdiction", p.jurisdictionId));

/**
 * Every current holder an Office page names with a Source (the rules of getOfficeView), as the claim it shows. A holder
 * without one is left out, as in Coverage: the page itself says there is nothing to stand on. With `districts` only District
 * holders, those of States whose sample has not passed (Story 11.3) included; else without the latter.
 */
async function shownHolders(now: Date, districts = false) {
  const s = await loadSuppressions(ENTITIES);
  const rows = withSuppression(s, "Tenure", await prisma.tenure.findMany({
    where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }], ...(districts ? { position: { layer: "DISTRICT" } } : {}) },
    select: {
      id: true, startDate: true, startDateApproximate: true, sourceId: true, sourceUpdatedAt: true, lastCheckedAt: true, sourceUrl: true,
      source: { select: SOURCE }, person: { select: { id: true, name: true } },
      position: { select: { ...OFFICE_IDS, title: true, layer: true, tier: true, jurisdiction: { select: { parentId: true } } } },
    },
  }));
  const gated = districts ? () => false : await districtGate(rows.map((t) => t.position));
  return rows.flatMap((t) => {
    const { position: p, person } = t;
    const source = buildProvenance(t.source, t.sourceUpdatedAt, t.lastCheckedAt, t.sourceUrl)?.source;
    if (!source || s.has("Person", person.id) || officeHidden(s, p) || gated(p) || freshness(p.layer, p.tier, t.lastCheckedAt, now) === "hidden") return [];
    return [{
      layer: p.layer, tier: p.tier, tenureId: t.id, personId: person.id, positionId: p.id,
      holderName: person.name, office: p.title.replace(/ \(seat \d+\)$/, ""), // as on the Office page (Story 8.3)
      startDate: t.startDate, startDateApproximate: t.startDateApproximate, sourceUrl: source.url,
      state: p.jurisdiction?.parentId ?? null, // of a District Office; the parent of any other place is not used
    }];
  });
}
/** Two draws at once (a stalled job taken up again, a second click): the second waits, then sees the first one's rows. */
const LOCK = Prisma.sql`SELECT pg_advisory_xact_lock(hashtext('audit-sample-draw'))`;

/** Draws this month's sample of every Layer that has none yet, so a retry or a second run in the month adds nothing. */
export async function drawAuditSamples(now = new Date()): Promise<{ layer: PositionLayer; drawn: number }[]> {
  const month = todayInIndia(now).slice(0, 7);
  const byLayer = new Map<PositionLayer, Awaited<ReturnType<typeof shownHolders>>>();
  for (const h of await shownHolders(now)) byLayer.set(h.layer, [...(byLayer.get(h.layer) ?? []), h]);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw(LOCK);
    const done = await tx.auditSample.findMany({ where: { month, jurisdictionId: null }, distinct: ["layer"], select: { layer: true } });
    for (const d of done) byLayer.delete(d.layer);
    const samples = Array.from(byLayer, ([layer, holders]) => ({ layer, rows: randomSample(holders, AUDIT_SIZE) }));
    await tx.auditSample.createMany({ data: samples.flatMap((x) => x.rows.map(({ state: _, ...r }) => ({ ...r, month, drawnAt: now }))) });
    return samples.map((x) => ({ layer: x.layer, drawn: x.rows.length }));
  });
}

/**
 * The rows as an ADMIN may see them. One about a holder, term or Office hidden since the draw, or about a Person or Office
 * no longer stored, keeps only its verdict: the claim, the second Source and the note can all name the person.
 */
async function toRows(samples: AuditSample[]): Promise<AuditSampleRow[]> {
  const [s, persons, offices] = await Promise.all([
    loadSuppressions(ENTITIES),
    prisma.person.findMany({ where: { id: { in: samples.map((x) => x.personId) } }, select: { id: true } }),
    prisma.position.findMany({ where: { id: { in: samples.map((x) => x.positionId) } }, select: OFFICE_IDS }),
  ]);
  const people = new Set(persons.map((p) => p.id));
  const officeOf = new Map(offices.map((o) => [o.id, o]));
  return samples.map((x) => {
    const office = officeOf.get(x.positionId);
    const shown = office && !officeHidden(s, office) && people.has(x.personId) && !s.has("Person", x.personId) && !s.has("Tenure", x.tenureId);
    return {
      id: x.id, month: x.month, drawnAt: x.drawnAt.toISOString(), layer: x.layer, tier: x.tier, verdict: x.verdict, checkedAt: x.checkedAt?.toISOString() ?? null,
      claim: shown ? {
        holderName: x.holderName, office: x.office, officeId: x.positionId,
        startDate: ymd(x.startDate), startDateApproximate: x.startDateApproximate,
        sourceUrl: s.has("Tenure", x.tenureId, "sourceUrl") || s.has("Tenure", x.tenureId, "sourceId") ? null : x.sourceUrl,
        secondSourceUrl: x.secondSourceUrl, note: x.note,
      } : null,
    };
  });
}

/**
 * GET /admin/audit-samples: the monthly draws, newest month first, then by Layer; or with `state` (IN-RJ) the District
 * samples of that State, newest first. A verdict does not move a row.
 */
export async function listAuditSamples({ state, limit, offset }: { state?: string; limit: number; offset: number }): Promise<AuditSampleList> {
  const jurisdictionId = state ? (await prisma.jurisdiction.findUnique({ where: { code: state }, select: { id: true } }))?.id ?? "" : null;
  const [rows, total, open] = await Promise.all([
    prisma.auditSample.findMany({ where: { jurisdictionId }, orderBy: [state ? { drawnAt: "desc" } : { month: "desc" }, { layer: "asc" }, { id: "asc" }], take: limit, skip: offset }),
    prisma.auditSample.count({ where: { jurisdictionId } }),
    prisma.auditSample.count({ where: { jurisdictionId, verdict: null } }),
  ]);
  return { data: await toRows(rows), total, open, limit, offset };
}

/**
 * Records or corrects a verdict. Null: no such sample. "hidden": the claim can no longer be read, so it can only be
 * marked UNVERIFIED (which lets the Layer's month complete).
 */
export async function setAuditVerdict(id: string, input: AuditVerdictInput, checkedBy: string, now = new Date()):
Promise<{ from: AuditVerdict | null; sample: AuditSampleRow } | "hidden" | null> {
  const before = await prisma.auditSample.findUnique({ where: { id } });
  if (!before) return null;
  if (input.verdict !== "UNVERIFIED" && !(await toRows([before]))[0].claim) return "hidden";
  const after = await prisma.auditSample.update({ where: { id }, data: {
    verdict: input.verdict, secondSourceUrl: input.secondSourceUrl ?? null, note: input.note ?? null, checkedBy, checkedAt: now,
  } });
  return { from: before.verdict, sample: (await toRows([after]))[0] };
}

const Z95 = 1.959964;
/** Wilson score interval, 95%, of `correct` out of `n`; null when n is 0. */
export function wilson(correct: number, n: number): [number, number] | null {
  if (!n) return null;
  const p = correct / n, z2 = Z95 ** 2;
  const mid = p + z2 / (2 * n), half = Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n)), d = 1 + z2 / n;
  return [Math.max(0, (mid - half) / d), Math.min(1, (mid + half) / d)];
}

/** Per Layer, its latest month whose every sample has a verdict. Counts only: a sample hidden later stays counted. */
export async function getAccuracy(): Promise<AccuracyResult[]> {
  const rows = await prisma.auditSample.groupBy({ by: ["layer", "month", "tier", "verdict"], where: { jurisdictionId: null }, _count: { _all: true } });
  return Array.from(new Set(rows.map((r) => r.layer))).flatMap((layer) => {
    const own = rows.filter((r) => r.layer === layer);
    const open = new Set(own.filter((r) => r.verdict === null).map((r) => r.month));
    const month = own.map((r) => r.month).filter((m) => !open.has(m)).sort().at(-1);
    if (!month) return [];
    const count = (verdict: AuditVerdict, tier?: "A") =>
      own.filter((r) => r.month === month && r.verdict === verdict && (!tier || r.tier === tier)).reduce((n, r) => n + r._count._all, 0);
    const correct = count("CORRECT"), checked = correct + count("WRONG"), a = count("CORRECT", "A");
    return [{ layer, month, correct, checked, unverified: count("UNVERIFIED"), interval: wilson(correct, checked), tierA: { correct: a, checked: a + count("WRONG", "A") } }];
  });
}

// ── Story 11.3: the District Audit Gate ─────────────────────────────────────────────────────────────────────────────

/** Every State with District holders that can be drawn, or with a sample: its last result and the sample still to be checked. */
export async function listDistrictGates(now = new Date()): Promise<DistrictGate[]> {
  const [holders, draws] = await Promise.all([shownHolders(now, true), gateDraws()]);
  const count = new Map<string, number>();
  for (const { state } of holders) if (state) count.set(state, (count.get(state) ?? 0) + 1);
  const ids = Array.from(new Set([...Array.from(count.keys()), ...Array.from(draws.keys())]));
  const states = ids.length ? await prisma.jurisdiction.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true }, orderBy: { name: "asc" } }) : [];
  return states.map(({ id, code, name }) => {
    const own = draws.get(id) ?? [], last = deciding(own), open = own.find((d) => d.unchecked);
    return {
      state: { code, name }, holders: count.get(id) ?? 0,
      open: open ? { drawnAt: open.drawnAt.toISOString(), total: open.total, unchecked: open.unchecked } : null,
      result: last && { drawnAt: last.drawnAt.toISOString(), total: last.total, correct: last.correct, wrong: last.wrong, unverified: last.unverified,
        interval: wilson(last.correct, last.total)!, passed: passes(last) },
    };
  });
}

/** Draws 30 of a State's current District holders, all if fewer. A sample still to be checked is finished first. */
export async function drawDistrictSample(code: string, now = new Date()): Promise<{ drawn: number } | "unknown" | "unfinished" | "no-holders"> {
  const state = await prisma.jurisdiction.findUnique({ where: { code }, select: { id: true, kind: true } });
  if (state?.kind !== "STATE") return "unknown";
  const holders = (await shownHolders(now, true)).filter((h) => h.state === state.id);
  if (!holders.length) return "no-holders";
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw(LOCK);
    if (await tx.auditSample.count({ where: { jurisdictionId: state.id, verdict: null } })) return "unfinished";
    const month = todayInIndia(now).slice(0, 7);
    const rows = randomSample(holders, AUDIT_SIZE).map(({ state: jurisdictionId, ...r }) => ({ ...r, jurisdictionId, month, drawnAt: now }));
    await tx.auditSample.createMany({ data: rows });
    return { drawn: rows.length };
  });
}
