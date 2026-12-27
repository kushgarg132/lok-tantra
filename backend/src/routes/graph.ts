import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { GraphService, MAX_TEMPORAL_DEPTH } from "@/lib/services/graph.service";
import { isRealIsoDate, todayInIndia } from "@/lib/services/temporal-graph";
import { canSeeAffidavits } from "@/lib/auth/guard";
import { getOfficeProfile, getPersonProfile } from "@/lib/data/profiles";

const isoDate = z.string().refine(isRealIsoDate, "date must be a real YYYY-MM-DD date");
// Bounded subgraphs (depth max 3) and one-hop neighborhoods are not lists, so no pagination. Search (Story 4.1) is the
// one paginated list here.
export const graphRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/graph/temporal", {
    schema: {
      querystring: z.object({
        date:  isoDate.optional(),
        depth: z.coerce.number().int().min(1).max(MAX_TEMPORAL_DEPTH).default(2),
      }),
    },
  }, async (req) => {
    const { date = todayInIndia(), depth } = req.query;
    return { data: await GraphService.getTemporalSubgraph(date, depth) };
  });

  app.get("/graph/search", {
    schema: {
      querystring: z.object({
        q:      z.string().trim().min(2).max(100),
        date:   isoDate.optional(),
        limit:  z.coerce.number().int().min(1).max(50).default(20),
        offset: z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { q, date = todayInIndia(), limit, offset } = req.query;
    const { data, total } = await GraphService.searchGraph(q, date, { limit, offset });
    return { data, meta: { total, limit, offset } };
  });

  app.get("/graph/expand", {
    schema: {
      querystring: z.object({
        nodeId: z.string().min(1).max(64),
        date:   isoDate.optional(),
      }),
    },
  }, async (req, reply) => {
    const { nodeId, date = todayInIndia() } = req.query;
    const data = await GraphService.expandNode(nodeId, date);
    if (!data) return reply.code(404).send({ error: "Not found" });
    // Tenures too: the client caches them so Time Travel can resolve the Offices an expansion adds (Story 3.2, 4.2 review).
    return { data: { nodes: data.nodes, edges: data.edges, tenures: data.tenures } };
  });

  const profile = {
    params:      z.object({ id: z.string().min(1).max(64) }),
    querystring: z.object({ date: isoDate.optional() }),
  };

  // :id is a Position id or an Institution id.
  app.get("/graph/office/:id", { schema: profile }, async (req, reply) => {
    const data = await getOfficeProfile(req.params.id, req.query.date ?? todayInIndia());
    if (!data) return reply.code(404).send({ error: "Not found" });
    // Exists, but not on this date: the sheet says which.
    if (typeof data === "string") return reply.code(404).send({ error: "Not found", reason: data });
    return { data };
  });

  app.get("/graph/person/:id", { schema: profile }, async (req, reply) => {
    const data = await getPersonProfile(req.params.id, req.query.date ?? todayInIndia(), await canSeeAffidavits(req, reply));
    if (!data) return reply.code(404).send({ error: "Not found" });
    return { data };
  });
};
