import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

const caseInclude = {
  court:               { select: { id: true, name: true, type: true } },
  articlesInterpreted: { select: { id: true, number: true, title: true } },
} as const;

export const judiciaryRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/judiciary", {
    schema: {
      querystring: z.object({
        type:   z.enum(["courts", "cases", "writs"]).optional(),
        // max 200 (not the usual 100): kept from the Next route for contract parity.
        limit:  z.coerce.number().int().min(1).max(200).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { type, limit, offset } = req.query;

    // Courts and writs are small fixed sets (the court hierarchy, the five writs): not paginated.
    if (type === "courts") {
      const courts = await prisma.court.findMany({ orderBy: { type: "asc" } });
      return { data: courts };
    }

    if (type === "cases") {
      const [cases, total] = await prisma.$transaction([
        prisma.landmarkCase.findMany({
          include: caseInclude,
          orderBy: { year: "asc" },
          take:    limit,
          skip:    offset,
        }),
        prisma.landmarkCase.count(),
      ]);
      return { data: cases, total, limit, offset };
    }

    if (type === "writs") {
      const writs = await prisma.writ.findMany();
      return { data: writs };
    }

    const [courts, cases, writs] = await Promise.all([
      prisma.court.findMany({ orderBy: { type: "asc" } }),
      prisma.landmarkCase.findMany({ include: caseInclude, orderBy: { year: "asc" }, take: 200 }),
      prisma.writ.findMany(),
    ]);

    return { data: { courts, cases, writs } };
  });
};
