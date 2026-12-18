import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getCourtsForView } from "@/lib/data/judiciary";
import { getLandmarkCasesForView } from "@/lib/data/constitution";
import type { JudiciaryView } from "@/types/views/judiciary";

/** GET /views/judiciary: the props of frontend/src/app/judiciary/page.tsx. */
export const judiciaryView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/judiciary", { schema: { querystring: z.object({}).strict() } }, async () => {
    const [courts, cases, writs] = await Promise.all([
      getCourtsForView(),
      getLandmarkCasesForView(),
      prisma.writ.findMany({ select: { id: true, name: true, meaning: true, usage: true } }),
    ]);

    // Story 5.11 (AC 6): the latest provenance row of each case the updater wrote; http(s) links only.
    const prov = cases.length ? await prisma.dataProvenance.findMany({
      where: { entityType: "case", entityId: { in: cases.map((c) => c.id) } },
      select: { entityId: true, fetchedAt: true, rawData: true }, orderBy: { fetchedAt: "desc" },
    }) : [];
    const source = new Map<string, { url: string; updatedAt: string }>();
    for (const p of prov) {
      const url = (p.rawData as { sourceUrl?: unknown } | null)?.sourceUrl;
      if (!source.has(p.entityId) && typeof url === "string" && /^https?:\/\//i.test(url)) source.set(p.entityId, { url, updatedAt: p.fetchedAt.toISOString() });
    }

    return { courts, cases: cases.map((c) => ({ ...c, source: source.get(c.id) ?? null })), writs } satisfies JudiciaryView;
  });
};
