import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getPowerView } from "@/lib/data/power";
import type { PowerView } from "@/types/views/power";

/** GET /views/power: the props of frontend/src/app/power/page.tsx (redesign phase 3). */
export const powerView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/power", { schema: { querystring: z.object({}).strict() } }, async () => (await getPowerView()) satisfies PowerView);
};
