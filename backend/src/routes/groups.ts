import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { getGroup } from "@/lib/data/group";
import { GROUP_KINDS, GROUP_SORT_KEYS, type GroupSort, type GroupView } from "@/types/views/group";

const SORTS = GROUP_SORT_KEYS.flatMap((k) => [k, `-${k}`]) as [GroupSort, ...GroupSort[]];

/** GET /groups/:kind/:id?sort=&limit=&offset= (Story 12.8): a cabinet, an Office of every State, or MPs, as a table. */
export const groupsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/groups/:kind/:id", {
    onRequest: requireCoveragePublic,
    schema: {
      params: z.object({ kind: z.enum(GROUP_KINDS), id: z.string().regex(/^[A-Za-z0-9-]{1,100}$/) }).strict(),
      querystring: z.object({
        sort:   z.enum(SORTS).optional(),
        limit:  z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      }).strict(),
    },
  }, async (req, reply) => {
    const group = await getGroup(req.params.kind, req.params.id, req.query);
    if (!group) return reply.code(404).send({ error: "Not found" });
    return group satisfies GroupView;
  });
};
