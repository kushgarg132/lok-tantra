import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { findLsSeats, getHouseParties } from "@/lib/data/house-parties";
import { BONDS } from "@/data/electoral-bonds";
import { LS_HISTORY } from "@/data/ls-history";
import type { ElectionsView, LsSeatPage } from "@/types/views/elections";

/** The elections page (redesign phase 4b): the figures, and the 2024 result seat by seat. */
export const electionsView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/elections/overview", { schema: { querystring: z.object({}).strict() } }, async () =>
    ({ ...(await getHouseParties()), history: LS_HISTORY, bonds: BONDS }) satisfies ElectionsView);

  const seats = z.object({
    state: z.string().max(60).optional(), q: z.string().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(543).default(0),
  }).strict();
  app.get("/views/elections/seats", { schema: { querystring: seats } }, async (req) => (await findLsSeats(req.query)) satisfies LsSeatPage);
};
