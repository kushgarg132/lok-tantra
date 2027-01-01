import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getMyArea } from "@/lib/data/my-area";
import { PIN } from "@/lib/data/pin";
import type { AreaView } from "@/types/views/area";

const CODE = z.string().regex(/^[A-Z0-9-]{2,32}$/).optional();

/** GET /views/area?pin=|pc=|state=|q= (or pin and pc) : who represents a place (redesign phase 4b). Public; names no MLA. */
export const areaView: FastifyPluginAsyncZod = async (app) => {
  const querystring = z.object({ pin: z.string().regex(PIN, "A PIN code has 6 digits").optional(), pc: CODE, state: CODE, q: z.string().max(100).optional() }).strict()
    .refine((x) => Object.keys(x).length <= 1 || (Object.keys(x).length === 2 && x.pin && x.pc), "Ask by one of pin, pc, state and q, or by pin and pc");
  app.get("/views/area", { schema: { querystring } }, async (req) => (await getMyArea(req.query)) satisfies AreaView);
};
