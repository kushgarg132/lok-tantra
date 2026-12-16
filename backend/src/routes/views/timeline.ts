import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getTimelineViewEvents } from "@/lib/data/timeline";
import type { TimelineView } from "@/types/views/timeline";

/** GET /views/timeline: the props of frontend/src/app/timeline/page.tsx. */
export const timelineView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/timeline", { schema: { querystring: z.object({}).strict() } }, async () => {
    return { events: await getTimelineViewEvents() } satisfies TimelineView;
  });
};
