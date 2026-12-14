import type { FastifyPluginAsync } from "fastify";

/** Liveness only: no database calls, so a slow dependency never fails the health check. */
export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/health", async () => ({ status: "ok" }));
};
