import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { canSeeCoverage, requireCoveragePublic } from "@/lib/auth/guard";
import { getHierarchy, getStateHierarchy } from "@/lib/data/hierarchy";
import { coveragePublic } from "@shared/flags";

/** The props of frontend/src/app/power/hierarchy/page.tsx (redesign phase 4a). */
export const hierarchyView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/hierarchy", { schema: { querystring: z.object({ chart: z.enum(["union", "courts", "india"]).default("union") }).strict() } }, async (req, reply) => {
    const { chart } = req.query;
    if (chart === "union") return getHierarchy(chart, false);
    // Judges and the heads of the States are coverage Facts: before launch the answer depends on who asks, so nothing may cache it.
    if (!coveragePublic()) reply.header("cache-control", "private, no-store");
    const all = await canSeeCoverage(req);
    if (chart === "india" && !all) return reply.code(404).send({ error: "Not found" });
    return getHierarchy(chart, all);
  });
  app.get("/views/hierarchy/state/:code", {
    onRequest: requireCoveragePublic, schema: { params: z.object({ code: z.string().regex(/^IN-[A-Z]{2}$/) }).strict() },
  }, async (req, reply) => (await getStateHierarchy(req.params.code)) ?? reply.code(404).send({ error: "Not found" }));
};
