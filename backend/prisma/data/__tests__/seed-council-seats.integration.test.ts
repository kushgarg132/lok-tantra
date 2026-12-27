import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

// Runs only against a migrated Postgres that already has the main and jurisdiction seeds:
// DATABASE_URL_TEST=postgresql://…/loktantra_test npm test -w backend
const url = process.env.DATABASE_URL_TEST;
if (url && !/\/[^/?]+_test(\?|$)/.test(url)) throw new Error("DATABASE_URL_TEST must name a database ending in _test");

describe.skipIf(!url)("seed-council-seats against a real Postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  const seed = () => {
    const r = spawnSync("npx", ["tsx", "prisma/seed-council-seats.ts"], { cwd: path.join(__dirname, "../../.."), env: { ...process.env, DATABASE_URL: url }, encoding: "utf8" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  };
  const others = () => prisma.position.findMany({ where: { institution: { slug: { not: "state-legislative-council" } } }, orderBy: { id: "asc" } });
  const seats = () => prisma.position.findMany({ where: { institution: { slug: "state-legislative-council" } }, orderBy: { id: "asc" }, include: { jurisdiction: { select: { code: true } } } });

  beforeAll(async () => { process.env.DATABASE_URL = url; ({ prisma } = await import("@/lib/db")); });
  afterAll(async () => { await prisma?.$disconnect(); });

  it("adds 426 Tier A State seats, touches no other Position, and a second run changes nothing", async () => {
    const before = await others();
    seed();
    const first = await seats();
    const per: Record<string, number> = {};
    for (const s of first) per[s.jurisdiction.code] = (per[s.jurisdiction.code] ?? 0) + 1;
    expect(per).toEqual({ "IN-AP": 58, "IN-BR": 75, "IN-KA": 75, "IN-MH": 78, "IN-TS": 40, "IN-UP": 100 });
    expect(first.every((s: { layer: string; tier: string }) => s.layer === "STATE" && s.tier === "A")).toBe(true);
    seed();
    expect((await seats()).map((s: { id: string }) => s.id)).toEqual(first.map((s: { id: string }) => s.id));
    expect(await others()).toEqual(before);
  }, 120_000);
});
