import "@/env";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { officeCatalogue } from "./data/office-catalogue";
import { OFFICE_POWERS } from "./data/office-powers";

// Story 9.1: the Office catalogue (prisma/data/office-catalogue.json) as Positions, plus the Institutions it needs.
// Idempotent and additive: upserts by catalogueKey, adopts a live Office with the same (institution, title) once,
// never deletes, never creates Tenures or Vacancies, never touches powers/powerStatements/historyFrom of a Position.

async function main() {
  const { institutions, offices } = officeCatalogue;
  return prisma.$transaction(async (tx) => {
    for (const i of institutions) {
      const statements = OFFICE_POWERS[i.slug];
      if (!statements) throw new Error(`No power statements for Institution ${i.slug} (prisma/data/office-powers.ts)`);
      const parent = await tx.institution.findUnique({ where: { slug: i.parentSlug }, select: { id: true } });
      if (!parent) throw new Error(`Parent Institution ${i.parentSlug} missing: run the main seed first (npm run db:seed)`);
      const { parentSlug: _p, ...data } = i;
      const powers = { powerStatements: statements as unknown as Prisma.InputJsonArray, powers: statements.map((s) => s.text) };
      await tx.institution.upsert({
        where: { slug: i.slug }, update: { ...data, ...powers, parentId: parent.id }, create: { ...data, ...powers, parentId: parent.id },
      });
    }

    const inst = new Map((await tx.institution.findMany({ select: { id: true, slug: true } })).map((r) => [r.slug, r.id]));
    const juris = new Map((await tx.jurisdiction.findMany({ where: { kind: { in: ["INDIA", "STATE"] } }, select: { id: true, code: true } }))
      .map((r) => [r.code, r.id]));
    const keys = offices.map((x) => x.key);
    let created = 0, adopted = 0, kept = 0;
    const select = { id: true, constitutionalBasis: true } as const;
    for (const o of offices) {
      const institutionId = inst.get(o.institution);
      if (!institutionId) throw new Error(`Office ${o.key}: Institution ${o.institution} missing`);
      const jurisdictionId = juris.get(o.jurisdiction);
      if (!jurisdictionId) throw new Error(`Office ${o.key}: Jurisdiction ${o.jurisdiction} missing: run db:seed:jurisdictions first`);
      const fields = { title: o.title, institutionId, jurisdictionId, layer: o.layer, tier: o.tier, catalogueKey: o.key, multiHolder: o.multiHolder };

      const own = await tx.position.findUnique({ where: { catalogueKey: o.key }, select });
      // A live Office made before the catalogue (seed-external-ids.ts, Story 5.4), or one whose key was renamed in the
      // file, is adopted, so its QID and Tenures stay. Same Institution, title and Jurisdiction (or none); never a guess.
      const candidates = own ? [] : await tx.position.findMany({
        where: {
          institutionId, title: o.title, seatNo: null,
          OR: [{ jurisdictionId }, { jurisdictionId: null }],
          AND: [{ OR: [{ catalogueKey: null }, { catalogueKey: { notIn: keys } }] }],
        },
        select,
      });
      if (candidates.length > 1) throw new Error(`Office ${o.key}: ${candidates.length} Positions could be adopted (${candidates.map((c) => c.id).join(", ")}); merge them by hand`);
      const row = own ?? candidates[0];
      if (!row) {
        await tx.position.create({ data: { ...fields, constitutionalBasis: o.constitutionalBasis } });
        created++;
        continue;
      }
      // A hand-set basis is kept; the catalogue only fills an empty one.
      await tx.position.update({ where: { id: row.id }, data: { ...fields, ...(row.constitutionalBasis ? {} : { constitutionalBasis: o.constitutionalBasis }) } });
      if (own) kept++; else adopted++;
    }

    // Checked inside the transaction: a wrong count throws and rolls the whole seed back.
    // Only the file's keys: a row dropped from the file stays (reported below) and must not fail the check.
    const count = async (where: Prisma.PositionWhereInput) => tx.position.count({ where: { catalogueKey: { in: keys }, ...where } });
    const expected = (pred: (x: (typeof offices)[number]) => boolean) => offices.filter(pred).length;
    for (const layer of ["UNION", "PARLIAMENT", "STATE"] as const) {
      for (const tier of ["A", "B"] as const) {
        const got = await count({ layer, tier });
        const want = expected((x) => x.layer === layer && x.tier === tier);
        if (got !== want) throw new Error(`Count mismatch for ${layer}/${tier}: got ${got}, expected ${want} (rolled back)`);
      }
    }
    const live = await tx.position.findMany({ where: { catalogueKey: { not: null }, layer: { not: "DISTRICT" } }, select: { catalogueKey: true } });
    const inFile = new Set(keys);
    const dropped = live.map((x) => x.catalogueKey!).filter((k) => !inFile.has(k));
    return { created, adopted, kept, total: offices.length, dropped };
  }, { timeout: 300_000, maxWait: 30_000 });
}

main()
  .then((r) => {
    console.log(`Offices seeded: ${r.total} in the catalogue; ${r.created} created, ${r.adopted} adopted, ${r.kept} kept`);
    if (r.dropped.length) console.warn(`Positions no longer in the catalogue (kept, not deleted): ${r.dropped.join(", ")}`);
  })
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
