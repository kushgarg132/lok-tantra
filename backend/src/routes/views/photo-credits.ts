import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getPhotoCredits } from "@/lib/data/photo";

const Query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(100), offset: z.coerce.number().int().min(0).max(100_000).default(0) }).strict();

/** GET /views/photo-credits: the props of frontend/src/app/photo-credits/page.tsx (redesign phase 4a). */
export const photoCreditsView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/photo-credits", { schema: { querystring: Query } }, async (req) => getPhotoCredits(req.query.limit, req.query.offset));
};
