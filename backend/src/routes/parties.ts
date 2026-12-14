import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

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
      const party = await prisma.politicalParty.findUnique({
        where: { abbreviation: abbr },
        include: {
          members: {
            select: { id: true, name: true, designation: true, constituency: true, state: true, thumbnailUrl: true },
            take: 50,
          },
        },
      });
      return { data: party };
    }

    const [parties, total] = await prisma.$transaction([
      prisma.politicalParty.findMany({
        select: {
          id: true, name: true, abbreviation: true, ideology: true, color: true,
          type: true, logoUrl: true, currentSeats: true, founded: true,
          _count: { select: { members: true } },
        },
        orderBy: { name: "asc" },
        take:    limit,
        skip:    offset,
      }),
      prisma.politicalParty.count(),
    ]);

    return { data: parties, total, limit, offset };
  });
};
