import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

// Runs only against a migrated Postgres that already has the main seed (npm run db:seed):
// DATABASE_URL_TEST=postgresql://…/loktantra_test npm test -w backend
const url = process.env.DATABASE_URL_TEST;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("DATABASE_URL_TEST must name a database ending in _test");

describe.skipIf(!url)("seed-jurisdictions against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  const seed = () => {
    const r = spawnSync("npx", ["tsx", "prisma/seed-jurisdictions.ts"], { cwd: path.join(__dirname, "../../.."), env: { ...process.env, DATABASE_URL: url }, encoding: "utf8" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  };
  const snapshot = async () => ({
    ids: (await prisma.jurisdiction.findMany({ select: { id: true }, orderBy: { code: "asc" } })).map((j: { id: string }) => j.id),
    seats: (await prisma.position.findMany({ where: { seatNo: { not: null } }, select: { id: true }, orderBy: { id: "asc" } })).map((p: { id: string }) => p.id),
  });

  beforeAll(async () => { process.env.DATABASE_URL = url; ({ prisma } = await import("@/lib/db")); seed(); }, 120_000);
  afterAll(async () => { await prisma?.$disconnect(); });

  it("creates 1 INDIA, 36 STATE, 543 PC", async () => {
    const by = async (kind: string) => prisma.jurisdiction.count({ where: { kind } });
    expect([await by("INDIA"), await by("STATE"), await by("PC")]).toEqual([1, 36, 543]);
    expect(await prisma.jurisdiction.count({ where: { kind: "PC", reservation: "SC" } })).toBe(84);
    expect(await prisma.jurisdiction.count({ where: { kind: "PC", reservation: "ST" } })).toBe(47);
  });

  it("parents every PC to its State and every State to India", async () => {
    expect(await prisma.jurisdiction.count({ where: { kind: "PC", parent: { kind: "STATE" } } })).toBe(543);
    expect(await prisma.jurisdiction.count({ where: { kind: "STATE", parent: { code: "IN" } } })).toBe(36);
  });

  it("links every StateUT and creates English aliases", async () => {
    expect(await prisma.stateUT.count({ where: { jurisdictionId: null } })).toBe(0);
    expect(await prisma.jurisdictionAlias.count({ where: { lang: "en", script: "Latn" } })).toBe(36 + 543);
  });

  it("creates 543 + 233 + 12 Tier A PARLIAMENT seat Positions", async () => {
    const seats = { seatNo: { not: null }, layer: "PARLIAMENT", tier: "A" };
    expect(await prisma.position.count({ where: { ...seats, institution: { slug: "lok-sabha" } } })).toBe(543);
    expect(await prisma.position.count({ where: { ...seats, institution: { slug: "rajya-sabha" }, jurisdiction: { kind: "STATE" } } })).toBe(233);
    expect(await prisma.position.count({ where: { ...seats, institution: { slug: "rajya-sabha" }, jurisdiction: { code: "IN" } } })).toBe(12);
  });

  it("splits the 233 Rajya Sabha State seats exactly as the Fourth Schedule file", async () => {
    const { rajyaSabhaFile: file } = await import("../eci");
    const rows = await prisma.position.groupBy({
      by: ["jurisdictionId"], where: { seatNo: { not: null }, institution: { slug: "rajya-sabha" }, jurisdiction: { kind: "STATE" } }, _count: true,
    });
    const codes = new Map((await prisma.jurisdiction.findMany({ where: { kind: "STATE" }, select: { id: true, code: true } })).map((j: { id: string; code: string }) => [j.id, j.code]));
    const db = Object.fromEntries(rows.map((r: { jurisdictionId: string; _count: number }) => [codes.get(r.jurisdictionId), r._count]));
    expect(db).toEqual(Object.fromEntries(file.states.map((s) => [s.stateIso, s.seats])));
  });

  it("leaves no Office Position without layer, tier or (for national offices) a Jurisdiction; catalogue Offices (9.1) have their own layer and tier", async () => {
    expect(await prisma.position.count({ where: { seatNo: null, jurisdictionId: null } })).toBe(0);
    expect(await prisma.position.count({ where: { seatNo: null, catalogueKey: null, layer: { notIn: ["UNION", "PARLIAMENT"] } } })).toBe(0);
    expect(await prisma.position.count({ where: { seatNo: null, catalogueKey: null, tier: { not: "A" } } })).toBe(0);
  });

  it("is idempotent: a second run changes no ids and no counts", async () => {
    const before = await snapshot();
    seed();
    expect(await snapshot()).toEqual(before);
  }, 120_000);
});
