import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { getJurisdictionView } from "@/lib/data/jurisdiction";
import { isRealIsoDate, todayInIndia } from "@shared/dates";
import type { JurisdictionView } from "@/types/views/jurisdiction";

// A date to look back at, never ahead: we hold no record of the future.
const pastDate = z.string().refine(isRealIsoDate, "on must be a real YYYY-MM-DD date").refine((d) => d <= todayInIndia(), "on must not be in the future");

/** GET /views/jurisdiction/:code?on=YYYY-MM-DD: the props of frontend/src/app/place/[code]/page.tsx and of /me (Story 8.15). */
export const jurisdictionView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/jurisdiction/:code", {
    onRequest: requireCoveragePublic,
    schema: { params: z.object({ code: z.string().regex(/^[A-Z0-9-]{2,32}$/) }).strict(), querystring: z.object({ on: pastDate.optional() }).strict() },
  }, async (req, reply) => {
    const { on } = req.query;
    const clock = new Date();
    const view = await getJurisdictionView(req.params.code, on && on < todayInIndia() ? new Date(on) : clock, clock);
    if (!view) return reply.code(404).send({ error: "Not found" });
    return view satisfies JurisdictionView;
  });
};
