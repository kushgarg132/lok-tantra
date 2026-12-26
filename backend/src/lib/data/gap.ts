import type { PositionLayer, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// Questions Ask could not answer (Story 12.6, D24), for the ADMIN view. No user, session or IP is stored.

/** The question text is dropped after this; the row stays for the counts. */
export const GAP_TEXT_DAYS = 90;

export type GapInput = { question: string; intent: string | null; slots: Prisma.InputJsonObject; office: string | null; layer: PositionLayer | null };

export const writeGap = (g: GapInput) => prisma.gap.create({ data: g, select: { id: true } });

/** Daily, from the worker. */
export async function purgeGapQuestions(now = new Date()): Promise<number> {
  const before = new Date(+now - GAP_TEXT_DAYS * 86_400_000);
  return (await prisma.gap.updateMany({ where: { createdAt: { lt: before }, question: { not: null } }, data: { question: null } })).count;
}

/** Counts by Office and by Layer, most asked first, with the latest questions. */
export async function getGapReport(limit: number, offset: number) {
  const [offices, layers, recent, total] = await Promise.all([
    prisma.gap.groupBy({ by: ["office", "layer"], where: { office: { not: null } }, _count: { _all: true }, orderBy: { _count: { office: "desc" } }, take: 100 }),
    prisma.gap.groupBy({ by: ["layer"], _count: { _all: true } }),
    prisma.gap.findMany({ where: { question: { not: null } }, orderBy: { createdAt: "desc" }, take: limit, skip: offset,
      select: { id: true, question: true, office: true, layer: true, createdAt: true } }),
    prisma.gap.count(),
  ]);
  return {
    offices: offices.map((o) => ({ office: o.office, layer: o.layer, count: o._count._all })),
    layers: layers.map((l) => ({ layer: l.layer, count: l._count._all })).sort((a, b) => b.count - a.count),
    recent, total, limit, offset,
  };
}
