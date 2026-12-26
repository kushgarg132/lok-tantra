import "@/env";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@/lib/db";

// Story 12.10: PIN codes and their constituencies from prisma/data/pin-constituencies.json, which
// scripts/build-pin-constituencies.py makes from the PIN and constituency maps. Replaces the pairs of this Source, in one
// transaction; PinCode rows stay. Safe to run again.

/** The day the file was built from its sources: change it with the file. */
const CHECKED = new Date("2026-12-26T00:00:00Z");
const SOURCE = "src_pin_areas";

async function main() {
  const file = JSON.parse(readFileSync(join(__dirname, "data/pin-constituencies.json"), "utf8")) as Record<string, [string, number][]>;
  return prisma.$transaction(async (tx) => {
    const places = new Map((await tx.jurisdiction.findMany({ where: { kind: "PC" }, select: { id: true, code: true } })).map((j) => [j.code, j.id]));
    await tx.pinCode.createMany({ data: Object.keys(file).map((code) => ({ code })), skipDuplicates: true });
    const pins = new Map((await tx.pinCode.findMany({ select: { id: true, code: true } })).map((p) => [p.code, p.id]));
    const data = Object.entries(file).flatMap(([pin, seats]) => seats.map(([seat, share]) => {
      const jurisdictionId = places.get(`PC-IN-${seat}`);
      if (!jurisdictionId) throw new Error(`PIN ${pin}: no Jurisdiction PC-IN-${seat}: run db:seed:jurisdictions first`);
      return { pinCodeId: pins.get(pin)!, jurisdictionId, share, sourceId: SOURCE, lastCheckedAt: CHECKED };
    }));
    await tx.pinCodeConstituency.deleteMany({ where: { sourceId: SOURCE } });
    for (let i = 0; i < data.length; i += 5000) await tx.pinCodeConstituency.createMany({ data: data.slice(i, i + 5000) });
    return { pins: Object.keys(file).length, pairs: data.length };
  }, { timeout: 120_000 });
}

main()
  .then((r) => console.log(`PIN codes: ${r.pins}, pairs: ${r.pairs}`))
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
