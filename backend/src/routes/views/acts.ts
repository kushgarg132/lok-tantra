import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getActsView } from "@/lib/data/acts";
import type { ActsView } from "@/types/views/acts";

/** GET /views/acts: the props of frontend/src/app/acts/page.tsx (Story 5.9). Paginated: the acts feed adds rows every week. */
export const actsView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/acts", {
    schema: { querystring: z.object({
      limit: z.coerce.number().int().min(1).max(100).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    }).strict() },
  }, async (req) => {
    const { limit, offset } = req.query;
    return { ...(await getActsView(limit, offset)), limit, offset } satisfies ActsView;
  });
};
