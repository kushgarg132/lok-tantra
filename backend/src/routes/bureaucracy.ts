import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";

// Not paginated: every list here is bounded by design. Levels are unique per (hierarchy, level)
// and the seed has 8 per hierarchy; civil services (4 seeded) and Union ministries (24 seeded)
// are fixed sets of the Government of India that change rarely and stay well under 100.
const central  = () => prisma.bureaucraticLevel.findMany({ where: { hierarchy: "central_secretariat" }, orderBy: { level: "asc" } });
const district = () => prisma.bureaucraticLevel.findMany({ where: { hierarchy: "district_administration" }, orderBy: { level: "asc" } });
const services = () => prisma.civilService.findMany({ orderBy: { name: "asc" } });
const ministries = () => prisma.ministry.findMany({ orderBy: { name: "asc" } });

export const bureaucracyRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/bureaucracy", {
    schema: { querystring: z.object({ type: z.enum(["central", "district", "services", "ministries"]).optional() }) },
  }, async (req) => {
    switch (req.query.type) {
      case "central":    return { data: await central() };
      case "district":   return { data: await district() };
      case "services":   return { data: await services() };
      case "ministries": return { data: await ministries() };
    }
    const [c, d, s, m] = await Promise.all([central(), district(), services(), ministries()]);
    return { data: { central: c, district: d, services: s, ministries: m } };
  });
};
