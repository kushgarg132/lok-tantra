import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getAssemblyStateNames } from "@/lib/data/elections";
import type { RepresentativesView } from "@/types/views/representatives";

/** GET /views/representatives: the props of frontend/src/app/representatives/page.tsx. */
export const representativesView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/representatives", { schema: { querystring: z.object({}).strict() } }, async () => {
    return { states: await getAssemblyStateNames() } satisfies RepresentativesView;
  });
};
