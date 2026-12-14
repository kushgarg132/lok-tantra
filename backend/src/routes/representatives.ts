import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import { getActivePositionForPerson } from "@/lib/data/tenure";
import { DiscoveryService } from "@/lib/services/discovery.service";

const ListQuery = z.object({
  state:   z.string().max(100).optional(),
  party:   z.string().max(100).optional(),
  chamber: z.enum(["lok_sabha", "rajya_sabha", "state_assembly", "state_council"]).optional(),
  q:       z.string().max(200).optional(),
  id:      z.string().cuid().optional(),
  limit:   z.coerce.number().int().min(1).max(100).default(50),
  offset:  z.coerce.number().int().min(0).default(0),
});

// Strings, not numbers: the old route treated an empty value as absent and fell through to
// the next parameter, which z.coerce.number() would turn into 0.
const DiscoverQuery = z.object({
  // Parsed with parseFloat as before; non-numeric or out-of-range coordinates are a 400 instead of NaN downstream.
  lat:          z.string().max(32).refine((v) => Math.abs(parseFloat(v)) <= 90, "Invalid latitude").optional(),
  lng:          z.string().max(32).refine((v) => Math.abs(parseFloat(v)) <= 180, "Invalid longitude").optional(),
  pincode:      z.string().max(10).optional(),
  constituency: z.string().max(100).optional(),
  state:        z.string().max(100).optional(),
});

const listSelect = {
  id: true, name: true, designation: true, state: true, constituency: true,
  chamber: true, thumbnailUrl: true, photoUrl: true,
  party: { select: { id: true, name: true, abbreviation: true, color: true } },
} as const;

export const representativesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/representatives", { schema: { querystring: ListQuery } }, async (req, reply) => {
    const { state, party, chamber, q: search, id, limit, offset } = req.query;

    if (id) {
      const person = await prisma.person.findUnique({
        where: { id },
        include: {
          party: { select: { id: true, name: true, abbreviation: true, color: true, logoUrl: true } },
        },
      });
      if (!person) return reply.code(404).send({ error: "Not found" });
      const currentPosition = await getActivePositionForPerson(id);
      return { data: { ...person, currentPosition } };
    }

    const where: Record<string, unknown> = {};
    if (state)   where.state   = state;
    if (chamber) where.chamber = chamber;

    if (party) {
      const partyRecord = await prisma.politicalParty.findFirst({
        where: { OR: [{ abbreviation: party }, { name: party }] },
        select: { id: true },
      });
      if (partyRecord) where.partyId = partyRecord.id;
    }

    const filtered = search
      ? {
          ...where,
          OR: [
            { name:         { contains: search, mode: "insensitive" as const } },
            { constituency: { contains: search, mode: "insensitive" as const } },
            { state:        { contains: search, mode: "insensitive" as const } },
            { designation:  { contains: search, mode: "insensitive" as const } },
          ],
        }
      : where;

    const [results, total] = await prisma.$transaction([
      prisma.person.findMany({ where: filtered, select: listSelect, orderBy: { name: "asc" }, take: limit, skip: offset }),
      prisma.person.count({ where: filtered }),
    ]);
    return { data: results, total, limit, offset };
  });

  // A static segment wins over a parametric one in Fastify's router, so /discover never reaches /:id.
  app.get("/representatives/discover", { schema: { querystring: DiscoverQuery } }, async (req, reply) => {
    const { lat, lng, pincode, constituency, state } = req.query;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let representatives: any[];
      if (lat && lng) {
        representatives = await DiscoveryService.findRepresentativesByLocation(parseFloat(lat), parseFloat(lng));
      } else if (pincode) {
        representatives = await DiscoveryService.findRepresentativesByPinCode(pincode);
      } else if (constituency) {
        representatives = await DiscoveryService.findRepresentativesByConstituency(constituency);
      } else if (state) {
        representatives = await DiscoveryService.findRepresentativesByState(state);
      } else {
        return reply.code(400).send({ error: "No valid search parameters provided" });
      }

      const data = representatives.map((p) => ({
        id: p.id,
        name: p.name,
        designation: p.designation ?? "",
        party: p.party?.abbreviation ?? "IND",
        partyColor: p.party?.color ?? "#808080",
        constituency: p.constituency ?? "",
        state: p.state ?? "",
        level: p.level ?? "central",
        chamber: p.chamber,
        contact: (p.contact as Record<string, string>) ?? {},
        profile: (p.profile as Record<string, unknown>) ?? {},
      }));
      return { data };
    } catch (error) {
      console.error("Discovery API Error:", error);
      return reply.code(500).send({ error: "Failed to discover representatives" });
    }
  });

  app.get("/representatives/:id", {
    schema: { params: z.object({ id: z.string().min(1).max(64) }) },
  }, async (req, reply) => {
    try {
      const profile = await DiscoveryService.getRepresentativeProfile(req.params.id);
      if (!profile) return reply.code(404).send({ error: "Representative not found" });
      return { data: profile };
    } catch (error) {
      console.error("Profile API Error:", error);
      return reply.code(500).send({ error: "Failed to fetch representative profile" });
    }
  });
};
