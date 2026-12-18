import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

// Story 9.1. Runs only against a migrated Postgres that already has the main, jurisdiction and external-id seeds:
// DATABASE_URL_TEST=postgresql://…/loktantra_test npm test -w backend
const url = process.env.DATABASE_URL_TEST;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("DATABASE_URL_TEST must name a database ending in _test");

describe.skipIf(!url)("seed-offices against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  const seed = () => {
    const r = spawnSync("npx", ["tsx", "prisma/seed-offices.ts"], { cwd: path.join(__dirname, "../../.."), env: { ...process.env, DATABASE_URL: url }, encoding: "utf8" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    return r.stdout + r.stderr;
  };
  const ids = async () => (await prisma.position.findMany({ where: { seatNo: null }, select: { id: true, catalogueKey: true }, orderBy: { id: "asc" } }));
  let before: { id: string; title: string }[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import("@/lib/db"));
    before = await prisma.position.findMany({ where: { seatNo: null, catalogueKey: null }, select: { id: true, title: true } });
    seed();
  }, 120_000);
  afterAll(async () => { await prisma?.$disconnect(); });

  it("creates every catalogue Office once and leaves no non-seat Position without a key", async () => {
    expect(await prisma.position.count({ where: { catalogueKey: { not: null } } })).toBe(338);
    expect(await prisma.position.count({ where: { seatNo: null, catalogueKey: null } })).toBe(0);
  });

  it("adopts the Offices that existed before, keeping their ids, Tenures and Wikidata ids", async () => {
    for (const p of before) {
      const row = await prisma.position.findUnique({ where: { id: p.id }, select: { title: true, catalogueKey: true } });
      expect(row?.catalogueKey, p.title).toBeTruthy();
    }
    const mapped = await prisma.externalId.findMany({ where: { entityType: "position", system: "wikidata" }, select: { entityId: true } });
    for (const m of mapped) expect(await prisma.position.count({ where: { id: m.entityId, catalogueKey: { not: null } } })).toBe(1);
  });

  it("moves the Cabinet Secretary to Tier B", async () => {
    const cs = await prisma.position.findUnique({ where: { catalogueKey: "union.cabinet-secretary" }, select: { tier: true } });
    expect(cs.tier).toBe("B");
  });

  it("is idempotent: a second run creates nothing and changes no id", async () => {
    const first = await ids();
    expect(seed()).toMatch(/0 created, 0 adopted, 338 kept/);
    expect(await ids()).toEqual(first);
  });

  it("keeps a hand-set basis, re-adopts a renamed key, and keeps (reports) a row dropped from the file", async () => {
    const key = "union.prime-minister";
    const pm = await prisma.position.findUnique({ where: { catalogueKey: key }, select: { id: true, constitutionalBasis: true } });
    await prisma.position.update({ where: { id: pm.id }, data: { constitutionalBasis: "Art. 75 (hand-set)", catalogueKey: "union.old-pm-key" } });
    const extra = await prisma.position.create({ data: { title: "Dropped Office", institutionId: (await prisma.institution.findUnique({ where: { slug: "pm" } })).id, layer: "UNION", tier: "A", catalogueKey: "union.dropped" }, select: { id: true } });
    try {
      const out = seed();
      expect(out).toMatch(/0 created, 1 adopted, 337 kept/);
      expect(out).toMatch(/union\.dropped/);
      const after = await prisma.position.findUnique({ where: { id: pm.id }, select: { catalogueKey: true, constitutionalBasis: true } });
      expect(after).toEqual({ catalogueKey: key, constitutionalBasis: "Art. 75 (hand-set)" });
    } finally {
      await prisma.position.delete({ where: { id: extra.id } });
      await prisma.position.update({ where: { id: pm.id }, data: { constitutionalBasis: pm.constitutionalBasis } });
    }
  });

  it("puts State Offices under their State and creates no Tenure", async () => {
    const gov = await prisma.position.findUnique({ where: { catalogueKey: "state.IN-MH.governor" }, select: { jurisdiction: { select: { code: true } }, _count: { select: { tenures: true } } } });
    expect(gov.jurisdiction.code).toBe("IN-MH");
    expect(gov._count.tenures).toBe(0);
  });
});
