import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { getJurisdictionView } from "@/lib/data/jurisdiction";
import type { JurisdictionView } from "@/types/views/jurisdiction";

/** GET /views/jurisdiction/:code: the props of frontend/src/app/place/[code]/page.tsx and of /me (Story 8.15). */
export const jurisdictionView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/jurisdiction/:code", {
    onRequest: requireCoveragePublic,
    schema: { params: z.object({ code: z.string().regex(/^[A-Z0-9-]{2,32}$/) }).strict(), querystring: z.object({}).strict() },
  }, async (req, reply) => {
    const view = await getJurisdictionView(req.params.code);
    if (!view) return reply.code(404).send({ error: "Not found" });
    return view satisfies JurisdictionView;
  });
};
