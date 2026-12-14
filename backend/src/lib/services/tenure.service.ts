import { prisma } from "@/lib/db";
import { publishTenureSync } from "@/lib/neo4j/sync-queue";
import type { Prisma } from "@prisma/client";

// Every Tenure write goes through here so Neo4j stays in sync (Architecture §5.4).
// Events are published only after the row is committed.

type DateInput = Date | string | null | undefined;

/** Throws before the write if a date is invalid or the tenure ends before it starts. */
export function assertTenureDates(startDate: DateInput, endDate: DateInput): void {
  const start = startDate == null ? null : new Date(startDate);
  const end = endDate == null ? null : new Date(endDate);
  if (start && Number.isNaN(start.getTime())) throw new Error("Tenure startDate is not a valid date");
  if (end && Number.isNaN(end.getTime())) throw new Error("Tenure endDate is not a valid date");
  if (start && end && end < start) throw new Error("Tenure endDate is before startDate");
}

export async function createTenure(data: Prisma.TenureUncheckedCreateInput) {
  assertTenureDates(data.startDate, data.endDate);
  const tenure = await prisma.tenure.create({ data });
  publishTenureSync("upsert", tenure);
  return tenure;
}

export async function updateTenure(id: string, data: Prisma.TenureUncheckedUpdateInput) {
  if (data.startDate !== undefined || data.endDate !== undefined) {
    const current = await prisma.tenure.findUniqueOrThrow({ where: { id }, select: { startDate: true, endDate: true } });
    assertTenureDates(
      data.startDate !== undefined ? (data.startDate as DateInput) : current.startDate,
      data.endDate !== undefined ? (data.endDate as DateInput) : current.endDate,
    );
  }
  const tenure = await prisma.tenure.update({ where: { id }, data });
  publishTenureSync("upsert", tenure);
  return tenure;
}

export async function deleteTenure(id: string) {
  const tenure = await prisma.tenure.delete({ where: { id } });
  publishTenureSync("delete", { id });
  return tenure;
}
