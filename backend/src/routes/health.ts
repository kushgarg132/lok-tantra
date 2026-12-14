import type { FastifyPluginAsync } from "fastify";
import Redis from "ioredis";
import { prisma } from "@/lib/db";

export const healthRoutes: FastifyPluginAsync = async (app) => {
  /** Liveness only: no database calls, so a slow dependency never fails the health check (Docker HEALTHCHECK). */
  app.get("/health", async () => ({ status: "ok" }));

  /** Readiness: the old Next /api/health body and rules. 503 only when Postgres is down. */
  app.get("/health/ready", async (_req, reply) => {
    const checks: Record<string, "ok" | "error"> = {};
    let overall: "healthy" | "degraded" | "unhealthy" = "healthy";

    try {
      await prisma.$queryRaw`SELECT 1`;
      checks.postgres = "ok";
    } catch {
      checks.postgres = "error";
      overall = "unhealthy";
    }

    // A short-lived client per check, closed whatever the outcome.
    const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
      connectTimeout: 2000,
      maxRetriesPerRequest: 1,
      lazyConnect: false,
    });
    redis.on("error", () => {}); // the failed ping below reports it
    try {
      await redis.ping();
      checks.redis = "ok";
    } catch {
      checks.redis = "error";
      if (overall === "healthy") overall = "degraded";
    } finally {
      redis.disconnect();
    }

    return reply
      .code(overall === "unhealthy" ? 503 : 200)
      .header("Cache-Control", "no-store")
      .header("X-Health-Check", "true")
      .send({ status: overall, version: process.env.npm_package_version ?? "unknown", checks, ts: Date.now() });
  });
};
