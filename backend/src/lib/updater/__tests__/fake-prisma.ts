// In-memory stand-in for the Prisma calls the updater makes, with transaction rollback.
// Test-only: it supports equality, `in`, `not`, `endsWith`, `hasSome`, `lt`, `lte`, `gt`, `isEmpty`, JSON `equals` (whole value) and `path`/`equals`, `OR` and `NOT` (same-row, or a relation seeded inside the row) filters and
// `select: { field: true }` and `groupBy({ by })`, nothing else (orderBy, take and skip are ignored).

import { Prisma } from "@prisma/client";
import { stableJson } from "../json";
import { normalizeName, trigramSimilarity } from "../match";

type Row = Record<string, unknown> & { id: string };
// Prisma writes DbNull as SQL NULL.
const db0 = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v === Prisma.DbNull ? null : v]));
type Where = Record<string, unknown>;
/** Object.assign that also understands Prisma's `{ increment: n }` update operator. */
const assign = (r: Row, data: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(db0(data))) {
    r[k] = v && typeof v === "object" && "increment" in v ? ((r[k] as number) ?? 0) + (v as { increment: number }).increment : v;
  }
};

const matches = (r: Row, where: Where = {}): boolean => Object.entries(where).every(([k, v]) => {
  if (k === "OR") return (v as Where[]).some((w) => matches(r, w));
  if (k === "NOT") return !matches(r, v as Where);
  if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
    if ("isEmpty" in v) return Array.isArray(r[k]) && ((r[k] as unknown[]).length === 0) === (v as { isEmpty: boolean }).isEmpty;
    if ("lt" in v) return r[k] != null && (r[k] as number) < ((v as { lt: unknown }).lt as number);
    if ("gt" in v) return r[k] != null && (r[k] as number) > ((v as { gt: unknown }).gt as number);
    if ("lte" in v) return r[k] != null && (r[k] as number) <= ((v as { lte: unknown }).lte as number);
    if ("equals" in v && !("path" in v)) return stableJson(r[k]) === stableJson((v as { equals: unknown }).equals); // whole JSON value
    if ("path" in v && "equals" in v) {
      const { path, equals } = v as { path: string[]; equals: unknown };
      return path.reduce<unknown>((o, key) => (o && typeof o === "object" ? (o as Record<string, unknown>)[key] : undefined), r[k]) === equals;
    }
    if ("hasSome" in v) return Array.isArray(r[k]) && (v as { hasSome: unknown[] }).hasSome.some((x) => (r[k] as unknown[]).includes(x));
    if ("in" in v) return (v as { in: unknown[] }).in.includes(r[k]);
    if ("endsWith" in v) return typeof r[k] === "string" && (r[k] as string).endsWith((v as { endsWith: string }).endsWith); // Story 5.9
    if ("startsWith" in v) return typeof r[k] === "string" && (r[k] as string).startsWith((v as { startsWith: string }).startsWith); // Story 10.7
    if ("not" in v) return r[k] !== (v as { not: unknown }).not && !(r[k] == null && (v as { not: unknown }).not == null);
    if (r[k] && typeof r[k] === "object" && !Array.isArray(r[k])) return matches(r[k] as Row, v as Where); // a relation seeded inside the row (Story 11.4)
    // compound unique key, e.g. { source_key: { source, key } }
    return matches(r, v as Where);
  }
  return r[k] === v;
});
const pick = (r: Row, select?: Record<string, boolean>) =>
  select ? Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, r[k]])) : { ...r };

let seq = 0;
const DEFAULTS: Record<string, () => Record<string, unknown>> = {
  changeProposal: () => ({ aiInput: null, aiKeys: [], before: null, candidates: null, person: null, entityId: null, aiGenerated: false, aiPending: false, reviewGroup: "", batchId: null, reviewedBy: null, reviewNote: null, appliedAt: null, createdAt: new Date(), kind: "source", reportTokenHash: null }),
  alertEvent: () => ({ context: null, resolvedAt: null, createdAt: new Date() }),
  person: () => ({ dateOfBirth: null, photoUrl: null, stateCode: null, constituency: null, fieldProvenance: null, lokSabhaTerms: [] }),
  source: () => ({ lastFetchedAt: null, fetchCount: 0, status: "active", permissionStatus: "unknown" }),
  vacancy: () => ({ endsOn: null, sourceId: null, lastCheckedAt: null }),
  portfolio: () => ({ endDate: null, startDateApproximate: false, sourceId: null, sourceUpdatedAt: null, lastCheckedAt: null, sourceUrl: null }),
  candidateRecord: () => ({ sourceId: null, lastCheckedAt: null, sourceUrl: null }),
  tenure: () => ({ partyName: null, termNo: null, sourceId: null, sourceUpdatedAt: null, lastCheckedAt: null }),
};

export function fakePrisma(seed: Record<string, Row[]> = {}) {
  let db: Record<string, Row[]> = structuredClone(seed);
  const t = (name: string) => (db[name] ??= []);
  const hooks = { failOn: (_model: string, _op: string, _args: unknown): void => {} };

  const model = (name: string) => ({
    findMany: async (a: { where?: Where; select?: Record<string, boolean> } = {}) => t(name).filter((r) => matches(r, a.where)).map((r) => pick(r, a.select)),
    findFirst: async (a: { where?: Where; select?: Record<string, boolean> } = {}) => { const r = t(name).find((x) => matches(x, a.where)); return r ? pick(r, a.select) : null; },
    findUnique: async (a: { where: Where; select?: Record<string, boolean> }) => { const r = t(name).find((x) => matches(x, a.where)); return r ? pick(r, a.select) : null; },
    findUniqueOrThrow: async (a: { where: Where; select?: Record<string, boolean> }) => {
      const r = t(name).find((x) => matches(x, a.where)); if (!r) throw new Error(`${name} not found`); return pick(r, a.select);
    },
    count: async (a: { where?: Where } = {}) => t(name).filter((r) => matches(r, a.where)).length,
    create: async (a: { data: Record<string, unknown>; select?: Record<string, boolean> }) => {
      hooks.failOn(name, "create", a);
      const r = { ...(DEFAULTS[name]?.() ?? {}), id: `${name}-${++seq}`, ...db0(a.data) } as Row; t(name).push(r); return pick(r, a.select);
    },
    update: async (a: { where: Where; data: Record<string, unknown> }) => {
      hooks.failOn(name, "update", a);
      const r = t(name).find((x) => matches(x, a.where)); if (!r) throw new Error(`${name} to update not found`);
      assign(r, Object.fromEntries(Object.entries(a.data).filter(([, v]) => v !== undefined))); return { ...r };
    },
    updateMany: async (a: { where: Where; data: Record<string, unknown> }) => {
      hooks.failOn(name, "updateMany", a);
      const rs = t(name).filter((x) => matches(x, a.where)); rs.forEach((r) => assign(r, a.data)); return { count: rs.length };
    },
    upsert: async (a: { where: Where; create: Record<string, unknown>; update: Record<string, unknown>; select?: Record<string, boolean> }) => {
      const r = t(name).find((x) => matches(x, a.where));
      hooks.failOn(name, "upsert", a);
      if (r) { assign(r, a.update); return pick(r, a.select); }
      const n = { ...(DEFAULTS[name]?.() ?? {}), id: `${name}-${++seq}`, ...db0(a.create) } as Row; t(name).push(n); return pick(n, a.select);
    },
    delete: async (a: { where: Where }) => {
      const i = t(name).findIndex((x) => matches(x, a.where)); if (i < 0) throw new Error(`${name} to delete not found`);
      const [r] = t(name).splice(i, 1); return r;
    },
    groupBy: async (a: { by: string[]; where?: Where }) => {
      const seen = new Map<string, Record<string, unknown>>();
      for (const r of t(name).filter((x) => matches(x, a.where))) seen.set(JSON.stringify(a.by.map((k) => r[k])), pick(r, Object.fromEntries(a.by.map((k) => [k, true]))));
      return Array.from(seen.values());
    },
    deleteMany: async (a: { where: Where }) => { const before = t(name).length; db[name] = t(name).filter((x) => !matches(x, a.where)); return { count: before - t(name).length }; },
  });

  const names = ["updateRun", "changeProposal", "sourceSnapshot", "externalId", "person", "tenure", "candidateRecord", "affidavit", "affidavitCase", "election", "electionResult", "personPartyHistory", "personRole", "source", "personAlias", "dataProvenance", "entityEvent", "alertEvent", "reviewBatch", "vacancy", "position", "stateUT", "activityRecord", "suppression",
    "act", "bill", // Story 5.9
    "institution", "portfolio", // Story 9.4
    "politicalParty", // Story 13.6
    "jurisdiction", "districtConstituency", // Epic 11
    "mediaAsset"]; // Redesign phase 4a
  const client: Record<string, unknown> = Object.fromEntries(names.map((n) => [n, model(n)]));
  client.jurisdiction = model("jurisdiction"); // Story 10.7
  client.$executeRaw = async () => 0; // raw SQL (advisory locks) is a no-op here
  // The only raw query is nameIndex() (similar.ts): the names' similarity to every person and alias.
  client.$queryRaw = async (_sql: TemplateStringsArray, names: string[]) => names.flatMap((key) => t("person").flatMap((p) => {
    const score = Math.max(...[p, ...t("personAlias").filter((a) => a.personId === p.id)].map((r) => trigramSimilarity(key, String(r.name))));
    return score >= 0.25 ? [{ key: normalizeName(key), personId: p.id, score }] : [];
  }));
  client.$transaction = async (arg: unknown) => {
    const saved = structuredClone(db);
    try { return typeof arg === "function" ? await arg(client) : await Promise.all(arg as Promise<unknown>[]); }
    catch (e) { db = saved; throw e; }
  };
  for (const n of ["landmarkCase", "court"]) client[n] = model(n); // Story 5.11
  return { prisma: client as never, rows: (n: string) => t(n), hooks };
}
