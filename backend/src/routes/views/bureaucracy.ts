import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getBureaucracyViewData } from "@/lib/data/institutions";
import type { BureaucracyView } from "@/types/views/bureaucracy";

/** GET /views/bureaucracy: the props of frontend/src/app/bureaucracy/page.tsx. */
export const bureaucracyView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/bureaucracy", { schema: { querystring: z.object({}).strict() } }, async () => {
    const { levels, services, ministryCount } = await getBureaucracyViewData();
    return { levels, services, ministryCount } satisfies BureaucracyView;
  });
};
