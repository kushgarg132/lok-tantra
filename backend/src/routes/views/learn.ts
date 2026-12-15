import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "@/lib/db";
import type { LearnView } from "@/types/views/learn";

/** GET /views/learn: the props of frontend/src/app/learn/page.tsx (LearnDashboard shows module content). */
export const learnView: FastifyPluginAsyncZod = async (app) => {
  app.get("/views/learn", { schema: { querystring: z.object({}).strict() } }, async () => {
    const paths = await prisma.learningPath.findMany({
      select: {
        id: true, title: true, description: true, level: true, estimatedHours: true, prerequisites: true,
        modules: {
          select: { id: true, title: true, description: true, type: true, content: true, estimatedMinutes: true, order: true },
          orderBy: { order: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    return { paths } satisfies LearnView;
  });
};
