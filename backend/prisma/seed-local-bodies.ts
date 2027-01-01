import "@/env";
import { prisma } from "@/lib/db";
import { headKey, LOCAL_BODIES } from "@shared/data/local-bodies";

// The towns of shared/src/data/local-bodies.ts as Jurisdictions, each with the Office of its head. Idempotent: upserts
// only, one transaction, no holders (those go in as hand entries, docs/etl-pipelines.md).

async function main() {
  return prisma.$transaction(async (tx) => {
    const house = await tx.institution.findUnique({ where: { slug: "municipalities" }, select: { id: true } });
    if (!house) throw new Error("Institution municipalities missing: run the main seed first (npm run db:seed)");
    for (const b of LOCAL_BODIES) {
      const district = await tx.jurisdiction.findUnique({ where: { code: b.district }, select: { id: true, kind: true } });
      if (district?.kind !== "DISTRICT") throw new Error(`No District ${b.district} for ${b.name}`);
      const place = { kind: "LOCAL", name: b.name, parentId: district.id } as const;
      const { id } = await tx.jurisdiction.upsert({ where: { code: b.code }, update: place, create: { code: b.code, ...place }, select: { id: true } });
      const office = { title: `${b.head}, ${b.name}`, institutionId: house.id, jurisdictionId: id, layer: "LOCAL_BODY", tier: "B", constitutionalBasis: "Art. 243R" } as const;
      await tx.position.upsert({ where: { catalogueKey: headKey(b.code) }, update: office, create: { catalogueKey: headKey(b.code), ...office } });
    }
    return LOCAL_BODIES.length;
  });
}

main()
  .then((n) => console.log(`Local bodies seeded: ${n}`))
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
