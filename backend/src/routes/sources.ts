import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { verifySource, getAllSources } from "@/lib/integrity/source-registry";

export const sourcesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/sources/verify", {
    schema: { querystring: z.object({ url: z.string().max(2048).optional(), list: z.string().max(16).optional() }) },
  }, async (req, reply) => {
    const { url, list } = req.query;
    if (list === "all") return { sources: getAllSources() };
    if (!url) return reply.code(400).send({ error: "url parameter required." });
    try {
      return verifySource(url);
    } catch {
      return reply.code(400).send({ error: "Invalid URL." });
    }
  });
};
