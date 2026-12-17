import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { getPersonView } from "@/lib/data/person";
import type { PersonView } from "@/types/views/person";

/** GET /views/person/:id: the props of frontend/src/app/p/[slug]/page.tsx (Story 8.14). */
export const personView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/person/:id", {
    onRequest: requireCoveragePublic,
    schema: { params: z.object({ id: z.string().min(1).max(64) }).strict(), querystring: z.object({}).strict() },
  }, async (req, reply) => {
    const person = await getPersonView(req.params.id);
    if (!person) return reply.code(404).send({ error: "Not found" });
    return person satisfies PersonView;
  });
};
