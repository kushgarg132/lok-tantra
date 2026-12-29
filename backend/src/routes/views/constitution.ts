import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getConstitutionArticle, getConstitutionIndex } from "@/lib/data/constitution";

/**
 * The Constitution reader (redesign phase 4b): the list of Articles, and one Article with its text. Not at /views/constitution: pages
 * built before it read another shape there, and get a 404 they can handle while a release is under way.
 */
export const constitutionView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/constitution/parts", { schema: { querystring: z.object({}).strict() } }, () => getConstitutionIndex());

  const params = z.object({ number: z.string().regex(/^\d{1,3}[A-Z]{0,2}$/) });
  app.get("/views/constitution/article/:number", { schema: { params } }, async (req, reply) =>
    (await getConstitutionArticle(req.params.number)) ?? reply.code(404).send({ error: "Article not found" }));
};
