import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getPartyWithMembers, listParties } from "@/lib/data/parties";

export const partiesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/parties", {
    schema: {
      querystring: z.object({
        abbr:   z.string().max(20).optional(),
        type:   z.enum(["ideology"]).optional(),
        limit:  z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { abbr, type, limit, offset } = req.query;

    if (type === "ideology") {
      // A fixed spectrum of a few positions: bounded by design, not paginated.
      const spectrum = await prisma.ideologyPosition.findMany({ orderBy: { order: "asc" } });
      return { data: spectrum };
    }

    if (abbr) {
      // An unknown abbreviation answers { data: null } with 200, as the Next route did.
      return { data: await getPartyWithMembers(abbr) };
    }

    const { rows: parties, total } = await listParties(limit, offset);
    return { data: parties, total, limit, offset };
  });
};
