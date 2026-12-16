import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getCourts } from "@/lib/data/judiciary";
import { getLandmarkCaseList, listLandmarkCases } from "@/lib/data/constitution";

export const judiciaryRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/judiciary", {
    schema: {
      querystring: z.object({
        type:   z.enum(["courts", "cases", "writs"]).optional(),
        limit:  z.coerce.number().int().min(1).max(100).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { type, limit, offset } = req.query;

    // Courts and writs are small fixed sets (the court hierarchy, the five writs): not paginated.
    if (type === "courts") {
      return { data: await getCourts() };
    }

    if (type === "cases") {
      const { rows, total } = await listLandmarkCases(undefined, limit, offset);
      return { data: rows, total, limit, offset };
    }

    if (type === "writs") {
      const writs = await prisma.writ.findMany();
      return { data: writs };
    }

    const [courts, cases, writs] = await Promise.all([
      getCourts(),
      getLandmarkCaseList(100),
      prisma.writ.findMany(),
    ]);

    return { data: { courts, cases, writs } };
  });
};
