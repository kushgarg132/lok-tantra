import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getBillsView } from "@/lib/data/bills";
import type { BillsView } from "@/types/views/bills";

/** GET /views/bills: the stored bills of frontend/src/app/constitution/acts/page.tsx (Story 5.8; newest 100, not paginated). */
export const billsView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/bills", { schema: { querystring: z.object({}).strict() } }, async () => {
    return { bills: await getBillsView() } satisfies BillsView;
  });
};
