import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import rateLimit from "@fastify/rate-limit";
import Redis from "ioredis";
import {
  hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler, type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { classifyRoute } from "@/lib/security/route-class";
import { healthRoutes } from "@/routes/health";
import { graphRoutes } from "@/routes/graph";

export type AppOptions = { rateLimit?: boolean; logger?: boolean };

/** Builds the API without listening, so tests can drive it with app.inject. */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  // Nginx (VM) and the Vercel rewrite sit in front: trust X-Forwarded-For for the client IP.
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // ── Error envelope (same shapes as the Next.js routes) ─────────────────────
  app.setErrorHandler<FastifyError>((error, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      // The raw Zod issues, the same `details` the Next routes returned from safeParse.
      return reply.code(400).send({ error: "Invalid query parameters", details: error.validation.map((v) => v.params.issue) });
    }
    if (error.validation) {
      return reply.code(400).send({ error: "Invalid query parameters", details: error.validation });
    }
    if (error.statusCode === 429) return reply.code(429).send({ error: "Too many requests" });
    req.log.error(error);
    console.error(`[API:${req.routeOptions.url ?? req.url}]`, error);
    return reply.code(500).send({ error: "Internal server error" });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "Not found" }));

  // ── Rate limiting on Redis, same classes and limits as the old middleware ─
  if (opts.rateLimit ?? true) {
    // Own small client that fails fast and fails open: the shared BullMQ connection
    // retries forever, which would hang every request while Redis is down.
    const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
      connectTimeout: 500, maxRetriesPerRequest: 1, enableOfflineQueue: false,
    });
    redis.on("error", () => {}); // reported by the rate limiter's skipOnError path
    app.addHook("onClose", async () => { redis.disconnect(); });
    await app.register(rateLimit, {
      redis,
      skipOnError: true,
      timeWindow: 60_000,
      max: (req) => classifyRoute(req.url).limit,
      keyGenerator: (req) => `${classifyRoute(req.url).cls}:${req.ip}`,
    });
  }

  await app.register(healthRoutes, { prefix: "/api" });
  await app.register(graphRoutes, { prefix: "/api" });
  return app;
}
