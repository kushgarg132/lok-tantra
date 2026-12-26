import "@/env";
import { prisma } from "@/lib/db";
import { acCode, assemblyFile, statesUtsFile } from "./data/eci";

// Story 10.2: every Assembly Constituency (AC-IN-xx-<no>) under its State, and its one MLA seat. The 24 seats of J&K under
// Pakistani occupation are not in the 2022 order's table, so they are not here. Idempotent: upserts only, one transaction.

const INSTITUTION = "state-legislative-assembly";
// The article that gives the House its seats; a UT's comes from its own article.
const BASIS: Record<string, string> = { "IN-DL": "Art. 239AA", "IN-PY": "Art. 239A", "IN-JK": "Art. 239A" };

async function main() {
  const { rows, states } = assemblyFile;
  const stateName = new Map(statesUtsFile.rows.map((s) => [s.isoCode, s.name]));
  const validFrom = new Map(states.map((s) => [s.stateIso, s.validFrom ? new Date(s.validFrom) : null]));
  const house = await prisma.institution.findUnique({ where: { slug: INSTITUTION }, select: { id: true } });
  if (!house) throw new Error(`Institution ${INSTITUTION} missing: run the main seed first (npm run db:seed)`);

  return prisma.$transaction(async (tx) => {
    const parents = new Map((await tx.jurisdiction.findMany({ where: { kind: "STATE" }, select: { id: true, code: true } })).map((j) => [j.code, j.id]));
    const aliases: { jurisdictionId: string; name: string; lang: string; script: string }[] = [];
    for (const { stateIso, number, name, reservation, alias } of rows) {
      const code = acCode(stateIso, number);
      const parentId = parents.get(stateIso);
      if (!parentId) throw new Error(`${code}: no State ${stateIso}: run db:seed:jurisdictions first`);
      const place = { name, parentId, reservation, validFrom: validFrom.get(stateIso) };
      const { id: jurisdictionId } = await tx.jurisdiction.upsert({ where: { code }, update: place, create: { kind: "AC", code, ...place }, select: { id: true } });
      const office = { title: `Member of the Legislative Assembly, ${name} (${stateName.get(stateIso)})`, layer: "STATE", tier: "A", constitutionalBasis: BASIS[stateIso] ?? "Art. 170" } as const;
      const key = { institutionId: house.id, jurisdictionId, seatNo: 1 };
      await tx.position.upsert({ where: { institutionId_jurisdictionId_seatNo: key }, update: office, create: { ...key, ...office }, select: { id: true } });
      for (const n of alias ? [name, alias] : [name]) aliases.push({ jurisdictionId, name: n, lang: "en", script: "Latn" });
    }
    await tx.jurisdictionAlias.createMany({ data: aliases, skipDuplicates: true });

    // Checked inside the transaction: a wrong count rolls the whole seed back.
    const counts = {
      constituencies: await tx.jurisdiction.count({ where: { kind: "AC", validTo: null } }),
      seats: await tx.position.count({ where: { institutionId: house.id, seatNo: { not: null }, tier: "A", jurisdiction: { kind: "AC", validTo: null } } }),
    };
    for (const [k, got] of Object.entries(counts)) if (got !== 4123) throw new Error(`Count mismatch for ${k}: got ${got}, expected 4123 (rolled back)`);
    return counts;
  }, { timeout: 300_000, maxWait: 30_000 });
}

main()
  .then((c) => console.log("Assembly seats seeded:", c))
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
