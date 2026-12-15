import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { TimelineView } from "@/types/views/timeline";

/** GET /views/timeline: the props of frontend/src/app/timeline/page.tsx. */
export const timelineView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/timeline", { schema: { querystring: z.object({}).strict() } }, async () => {
    const events = await prisma.timelineEvent.findMany({
      select: { id: true, displayDate: true, title: true, description: true, category: true, significance: true },
      orderBy: { date: "asc" },
    });
    return { events } satisfies TimelineView;
  });
};
