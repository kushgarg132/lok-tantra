import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { canSeeAffidavits } from "@/lib/auth/guard";
import { coveragePublic } from "@shared/flags";
import { findPartyId, getRepresentativeById, listRepresentatives } from "@/lib/data/representatives";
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

export const representativesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/representatives", { schema: { querystring: ListQuery } }, async (req, reply) => {
    const { state, party, chamber, q: search, id, limit, offset } = req.query;

    if (id) {
      const person = await getRepresentativeById(id);
      if (!person) return reply.code(404).send({ error: "Not found" });
      return { data: person };
    }

    const where: Record<string, unknown> = {};
    if (state)   where.state   = state;
    if (!coveragePublic()) where.chamber = { in: ["lok_sabha", "rajya_sabha"].filter((c) => !chamber || c === chamber) }; // the names of MLAs wait for the launch
    else if (chamber) where.chamber = chamber;

    if (party) {
      const partyId = await findPartyId(party);
      // A hidden party lists no one: its membership is the hidden Fact.
      if (partyId === false) return { data: [], total: 0, limit, offset };
      if (partyId) where.partyId = partyId;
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

    const { rows, total } = await listRepresentatives(filtered, limit, offset);
    return { data: rows, total, limit, offset };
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

      const data = representatives.filter((p) => coveragePublic() || p.chamber !== "state_assembly").map((p) => ({
        id: p.id,
        name: p.name,
        designation: p.designation ?? "",
        party: p.party?.abbreviation ?? "Party not recorded",
        partyColor: p.party?.color ?? "#808080",
        constituency: p.constituency ?? "",
        state: p.state ?? "",
        photo: p.photo ?? null,
        level: p.level ?? "central",
        chamber: p.chamber,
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
      const profile = await DiscoveryService.getRepresentativeProfile(req.params.id, await canSeeAffidavits(req, reply));
      if (!profile) return reply.code(404).send({ error: "Representative not found" });
      return { data: profile };
    } catch (error) {
      console.error("Profile API Error:", error);
      return reply.code(500).send({ error: "Failed to fetch representative profile" });
    }
  });
};
