import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { getOfficeView } from "@/lib/data/office";
import type { OfficeView } from "@/types/views/office";

/** GET /views/office/:id: the props of frontend/src/app/o/[id]/page.tsx (Story 9.11). */
export const officeView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/office/:id", {
    onRequest: requireCoveragePublic,
    schema: { params: z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).strict(), querystring: z.object({}).strict() },
  }, async (req, reply) => {
    const office = await getOfficeView(req.params.id);
    if (!office) return reply.code(404).send({ error: "Not found" });
    return office satisfies OfficeView;
  });
};
