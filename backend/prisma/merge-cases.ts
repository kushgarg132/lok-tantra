import type { PrismaClient } from "@prisma/client";
import { CASE_NOTES } from "./data/constitution-notes";

/** One row per case with our checked note; the same case under an older name is merged into it. All or nothing, and never a row something else names. */
export const mergeCases = (prisma: PrismaClient, notes = CASE_NOTES) => prisma.$transaction(async (tx) => {
  for (const { was = [], articles, name, ...note } of notes) {
    const rows = await tx.landmarkCase.findMany({ where: { name: { in: [name, ...was] } }, select: { id: true, name: true } });
    const keep = rows.find((r) => r.name === name) ?? rows[0];
    if (!keep) continue; // seed-political adds the newer cases; run this seed again after it
    const old = rows.filter((r) => r !== keep).map((r) => r.id);
    if (old.length) {
      const where = { entityId: { in: old } };
      const used = (await Promise.all([tx.suppression.count({ where }), tx.externalId.count({ where }), tx.dataProvenance.count({ where }), tx.entityEvent.count({ where })])).reduce((a, b) => a + b);
      if (used) throw new Error(`${name}: ${used} hidden facts, ids, sources or events name a duplicate row (${old.join(", ")}); move them to ${keep.id} first`);
      await tx.landmarkCase.deleteMany({ where: { id: { in: old } } });
      console.log(`  Merged ${old.length} duplicate of ${name}`);
    }
    await tx.landmarkCase.update({ where: { id: keep.id }, data: { name, ...note, articlesInterpreted: { set: articles.map((number) => ({ number })) } } });
  }
}, { timeout: 60_000 });
