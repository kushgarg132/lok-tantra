import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { GraphService, MAX_TEMPORAL_DEPTH } from "@/lib/services/graph.service";
import { isRealIsoDate, todayInIndia } from "@/lib/services/temporal-graph";
import { getOfficeProfile, getPersonProfile } from "@/lib/data/profiles";

const isoDate = z.string().refine(isRealIsoDate, "date must be a real YYYY-MM-DD date");
const nodeId = z.string().max(64).optional();
/** Hierarchy depth is interpolated into a variable-length Cypher pattern, so it is capped. */
export const MAX_HIERARCHY_DEPTH = 5;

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
    const data = await getPersonProfile(req.params.id, req.query.date ?? todayInIndia());
    if (!data) return reply.code(404).send({ error: "Not found" });
    return { data };
  });

  // The three routes below keep the old Next handlers' own 400 and 500 bodies.
  app.get("/graph/hierarchy", {
    schema: {
      querystring: z.object({
        id:    nodeId,
        depth: z.coerce.number().int().min(1).max(MAX_HIERARCHY_DEPTH).default(3),
      }),
    },
  }, async (req, reply) => {
    const { id, depth } = req.query;
    if (!id) return reply.code(400).send({ error: "Missing required parameter 'id'" });
    try {
      return { data: await GraphService.getInstitutionalHierarchy(id, { depth }) };
    } catch (error) {
      console.error("Hierarchy API Error:", error);
      return reply.code(500).send({ error: "Failed to fetch institutional hierarchy" });
    }
  });

  app.get("/graph/network", { schema: { querystring: z.object({ id: nodeId }) } }, async (req, reply) => {
    const { id } = req.query;
    if (!id) return reply.code(400).send({ error: "Missing required parameter 'id'" });
    try {
      return { data: await GraphService.getPoliticalNetwork(id) };
    } catch (error) {
      console.error("Network API Error:", error);
      return reply.code(500).send({ error: "Failed to fetch political network" });
    }
  });

  app.get("/graph/path", { schema: { querystring: z.object({ from: nodeId, to: nodeId }) } }, async (req, reply) => {
    const { from, to } = req.query;
    if (!from || !to) return reply.code(400).send({ error: "Missing required parameters 'from' and 'to'" });
    try {
      return { data: await GraphService.getShortestPath(from, to) };
    } catch (error) {
      console.error("Path API Error:", error);
      return reply.code(500).send({ error: "Failed to fetch shortest path" });
    }
  });
};
