import "@/env";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { councilFile, statesUtsFile } from "./data/eci";
import { OFFICE_POWERS } from "./data/office-powers";

// Story 10.12: the seats of the six Legislative Councils, as numbered slots under their State (like the Rajya Sabha's), and
// the Institution they belong to. Idempotent: upserts only, one transaction.

const SLUG = "state-legislative-council";

async function main() {
  const stateName = new Map(statesUtsFile.rows.map((s) => [s.isoCode, s.name]));
  return prisma.$transaction(async (tx) => {
    const parent = await tx.institution.findUnique({ where: { slug: "constitution" }, select: { id: true } });
    if (!parent) throw new Error("Institution constitution missing: run the main seed first (npm run db:seed)");
    const statements = OFFICE_POWERS[SLUG];
    const data = {
      name: "State Legislative Council (Vidhan Parishad)", type: "institution", branch: "legislature", level: "state",
      description: "The upper House of the legislature in the six States that have one.", constitutionalBasis: "Art. 168-212", parentId: parent.id,
      powerStatements: statements as unknown as Prisma.InputJsonArray, powers: statements.map((s) => s.text),
    };
    const house = await tx.institution.upsert({ where: { slug: SLUG }, update: data, create: { slug: SLUG, ...data }, select: { id: true } });

    for (const { stateIso, seats } of councilFile.states) {
      const state = await tx.jurisdiction.findUnique({ where: { code: stateIso }, select: { id: true } });
      if (!state) throw new Error(`No State ${stateIso}: run db:seed:jurisdictions first`);
      for (let seatNo = 1; seatNo <= seats; seatNo++) {
        const office = { title: `Member of the Legislative Council, ${stateName.get(stateIso)} (seat ${seatNo})`, layer: "STATE", tier: "A", constitutionalBasis: "Art. 171" } as const;
        const key = { institutionId: house.id, jurisdictionId: state.id, seatNo };
        await tx.position.upsert({ where: { institutionId_jurisdictionId_seatNo: key }, update: office, create: { ...key, ...office }, select: { id: true } });
      }
    }

    // Checked inside the transaction: a wrong count rolls the whole seed back.
    const got = await tx.position.count({ where: { institutionId: house.id, seatNo: { not: null }, layer: "STATE", tier: "A" } });
    if (got !== 426) throw new Error(`Count mismatch for council seats: got ${got}, expected 426 (rolled back)`);
    return got;
  }, { timeout: 300_000, maxWait: 30_000 });
}

main()
  .then((n) => console.log(`Legislative Council seats seeded: ${n}`))
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
