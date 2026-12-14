import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { GraphService, MAX_TEMPORAL_DEPTH } from "@/lib/services/graph.service";
import { isRealIsoDate, todayInIndia } from "@/lib/services/temporal-graph";

const isoDate = z.string().refine(isRealIsoDate, "date must be a real YYYY-MM-DD date");

// Not list endpoints: bounded subgraphs (depth max 3) and one-hop neighborhoods, so no pagination.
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
    return { data: { nodes: data.nodes, edges: data.edges } };
  });
};
