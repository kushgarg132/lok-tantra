import { prisma } from "@/lib/db";
import { publishTenureSync } from "@/lib/neo4j/sync-queue";
import type { Prisma } from "@prisma/client";

// Every Tenure write goes through here so Neo4j stays in sync (Architecture §5.4).
// Events are published only after the row is committed.

export async function createTenure(data: Prisma.TenureUncheckedCreateInput) {
  const tenure = await prisma.tenure.create({ data });
  publishTenureSync("upsert", tenure);
  return tenure;
}

export async function updateTenure(id: string, data: Prisma.TenureUncheckedUpdateInput) {
  const tenure = await prisma.tenure.update({ where: { id }, data });
  publishTenureSync("upsert", tenure);
  return tenure;
}

export async function deleteTenure(id: string) {
  const tenure = await prisma.tenure.delete({ where: { id } });
  publishTenureSync("delete", { id });
  return tenure;
}
