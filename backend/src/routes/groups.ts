import { Readable } from "node:stream";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireCoveragePublic } from "@/lib/auth/guard";
import { getGroup } from "@/lib/data/group";
import { CSV_MAX_ROWS, groupCsv } from "@/lib/data/group-csv";
import { GROUP_KINDS, GROUP_SORT_KEYS, type GroupSort, type GroupView } from "@/types/views/group";

const SORTS = GROUP_SORT_KEYS.flatMap((k) => [k, `-${k}`]) as [GroupSort, ...GroupSort[]];

const params = z.object({ kind: z.enum(GROUP_KINDS), id: z.string().regex(/^[A-Za-z0-9-]{1,100}$/) }).strict();
const sort = z.enum(SORTS).optional();

/** GET /groups/:kind/:id?sort=&limit=&offset= (Story 12.8): a cabinet, an Office of every State, or MPs, as a table. */
export const groupsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/groups/:kind/:id", {
    onRequest: requireCoveragePublic,
    schema: {
      params,
      querystring: z.object({
        sort,
        limit:  z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      }).strict(),
    },
  }, async (req, reply) => {
    const group = await getGroup(req.params.kind, req.params.id, req.query);
    if (!group) return reply.code(404).send({ error: "Not found" });
    return group satisfies GroupView;
  });

  /** The whole group as a CSV file (Story 12.9), in the order of the page. */
  app.get("/groups/:kind/:id.csv", {
    onRequest: requireCoveragePublic,
    schema: { params, querystring: z.object({ sort }).strict() },
  }, async (req, reply) => {
    const { kind, id } = req.params;
    const group = await getGroup(kind, id, { sort: req.query.sort, limit: CSV_MAX_ROWS, offset: 0 });
    if (!group) return reply.code(404).send({ error: "Not found" });
    if (group.total > CSV_MAX_ROWS) reply.header("x-truncated", "true");
    return reply.type("text/csv; charset=utf-8").header("cache-control", "private, no-store")
      .header("content-disposition", `attachment; filename="loktantra-${kind}-${id}.csv"`).send(Readable.from(groupCsv(group)));
  });
};
