import { prisma } from "@/lib/db";
import { loadSuppressions, withSuppression } from "@/lib/data/suppression";

// Story 8.3: the only Jurisdiction mutation besides upsert-from-seed. Nothing deletes a Jurisdiction (FKs are Restrict).

// Aliases are names of their Jurisdiction: they hide with it.
export async function getJurisdictionByCode(code: string) {
  const s = await loadSuppressions(["Jurisdiction"]);
  return withSuppression(s, "Jurisdiction", await prisma.jurisdiction.findUnique({ where: { code }, include: { aliases: true } }));
}

export async function getJurisdictionChildren(code: string) {
  const s = await loadSuppressions(["Jurisdiction"]);
  return withSuppression(s, "Jurisdiction", await prisma.jurisdiction.findMany({ where: { parent: { code } }, orderBy: { code: "asc" } }));
}

/** Closing a Jurisdiction sets validTo; it never deletes. */
export async function closeJurisdiction(code: string, validTo: Date) {
  const j = await prisma.jurisdiction.findUnique({ where: { code }, select: { id: true, validFrom: true, validTo: true } });
  if (!j) throw new Error(`Unknown Jurisdiction ${code}`);
  if (j.validTo) throw new Error(`${code} is already closed (validTo ${j.validTo.toISOString()})`);
  if (j.validFrom && validTo < j.validFrom) throw new Error(`validTo ${validTo.toISOString()} is before validFrom for ${code}`);
  return prisma.jurisdiction.update({ where: { code }, data: { validTo } });
}
