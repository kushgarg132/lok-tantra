import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import Redis from "ioredis";
import {
  hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler, type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { classifyRoute } from "@/lib/security/route-class";
import { healthRoutes } from "@/routes/health";
import { authRoutes } from "@/routes/auth";
import { viewRoutes } from "@/routes/views";
import { coverageRoutes } from "@/routes/coverage";
import { graphRoutes } from "@/routes/graph";
import { constitutionRoutes } from "@/routes/constitution";
import { electionsRoutes } from "@/routes/elections";
import { partiesRoutes } from "@/routes/parties";
import { judiciaryRoutes } from "@/routes/judiciary";
import { timelineRoutes } from "@/routes/timeline";
import { learnRoutes } from "@/routes/learn";
import { institutionsRoutes } from "@/routes/institutions";
import { representativesRoutes } from "@/routes/representatives";
import { bureaucracyRoutes } from "@/routes/bureaucracy";
import { simulatorRoutes } from "@/routes/simulator";
import { citizenActionRoutes } from "@/routes/citizen-action";
import { sourcesRoutes } from "@/routes/sources";
import { searchRoutes } from "@/routes/search";
import { groupsRoutes } from "@/routes/groups";
import { placesRoutes } from "@/routes/places";
import { assistantRoutes } from "@/routes/assistant";
import { askRoutes } from "@/routes/ask";
import { mediaRoutes } from "@/routes/media";
import { moderationRoutes } from "@/routes/moderation";
import { adminRoutes } from "@/routes/admin";
import { reportsRoutes } from "@/routes/reports";


/** rateLimit: true = Redis (default), "memory" = the plugin's local store (tests), false = off. */
export type AppOptions = { rateLimit?: boolean | "memory"; logger?: boolean };

// Proxies we trust to set X-Forwarded-For: Nginx and the Next rewrite reach the API from
// loopback or a private (Docker) network. req.ip is then the right-most address that is
// not one of these, so a client-sent X-Forwarded-For cannot choose its rate-limit bucket.
export const TRUSTED_PROXIES = ["loopback", "linklocal", "uniquelocal"];

const VALIDATION_MESSAGES: Record<string, string> = {
  querystring: "Invalid query parameters",
  body:        "Invalid request body",
  params:      "Invalid path parameters",
  headers:     "Invalid headers",
};

/** Rate-limit class from the matched route, so percent-encoded paths can't pick a looser class. */
function routeClass(req: FastifyRequest) {
  return classifyRoute(req.routeOptions.url ?? decodeSafe(req.url.split("?")[0]));
}

function decodeSafe(path: string): string {
  try { return decodeURIComponent(path); } catch { return path; }
}

/** Builds the API without listening, so tests can drive it with app.inject. */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: TRUSTED_PROXIES,
    // Idle keep-alive sockets (Nginx, the Next proxy) must not hold up close() on shutdown.
    forceCloseConnections: "idle",
    // Same parsing as the Next routes' Object.fromEntries(searchParams): a repeated key keeps its last value.
    routerOptions: { querystringParser: (str) => Object.fromEntries(new URLSearchParams(str)) },
    // Router-level errors (e.g. a malformed %-encoding) get the same envelope as everything else.
    frameworkErrors: (error, _req, reply) => {
      const status = error.statusCode && error.statusCode < 500 ? error.statusCode : 400;
      (reply as FastifyReply).code(status).send({ error: "Bad request" });
    },
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // ── Error envelope (same shapes as the Next.js routes) ─────────────────────
  app.setErrorHandler<FastifyError>((error, req, reply) => {
    const label = VALIDATION_MESSAGES[error.validationContext ?? "querystring"] ?? "Invalid request";
    if (hasZodFastifySchemaValidationErrors(error)) {
      // The raw Zod issues, the same `details` the Next routes returned from safeParse.
      return reply.code(400).send({ error: label, details: error.validation.map((v) => v.params.issue) });
    }
    if (error.validation) return reply.code(400).send({ error: label, details: error.validation });
    if (error.statusCode === 429) {
      return reply.code(429).send({ error: "Rate limit exceeded. Please slow down." });
    }
    // Client errors raised by Fastify itself (bad JSON, 413, 415, ...) keep their status.
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: error.message || "Bad request" });
    }
    req.log.error(error);
    console.error(`[API:${req.routeOptions.url ?? req.url}]`, error);
    return reply.code(500).send({ error: "Internal server error" });
  });

  // ── Rate limiting on Redis, same classes and limits as the old middleware ─
  const limited = opts.rateLimit ?? true;
  const common = {
    timeWindow: 60_000,
    max: (req: FastifyRequest) => routeClass(req).limit,
    keyGenerator: (req: FastifyRequest) => `${routeClass(req).cls}:${req.ip}`,
  };
  if (limited === "memory") {
    await app.register(rateLimit, common);
  } else if (limited) {
    // Own small client that fails fast and fails open: the shared BullMQ connection
    // retries forever, which would hang every request while Redis is down or silent.
    const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
      connectTimeout: 500, commandTimeout: 250, maxRetriesPerRequest: 1, enableOfflineQueue: false,
    });
    // Log state changes only, not every failed command.
    let down = false;
    redis.on("error", (err) => {
      if (!down) { down = true; console.warn("[rate-limit] Redis unavailable, limits off until it returns:", err.message); }
    });
    redis.on("ready", () => {
      if (down) { down = false; console.warn("[rate-limit] Redis back, limits on"); }
    });
    app.addHook("onClose", async () => { redis.disconnect(); });
    await app.register(rateLimit, {
      ...common,
      redis,
      skipOnError: true,
    });
  }

  const notFound = (_req: FastifyRequest, reply: FastifyReply) => reply.code(404).send({ error: "Not found" });
  if (limited) app.setNotFoundHandler({ preHandler: app.rateLimit() }, notFound);
  else app.setNotFoundHandler(notFound);

  // ── Route groups, all under /api ──
  await app.register(healthRoutes, { prefix: "/api" });
  await app.register(graphRoutes, { prefix: "/api" });
  await app.register(constitutionRoutes, { prefix: "/api" });
  await app.register(electionsRoutes, { prefix: "/api" });
  await app.register(partiesRoutes, { prefix: "/api" });
  await app.register(judiciaryRoutes, { prefix: "/api" });
  await app.register(timelineRoutes, { prefix: "/api" });
  await app.register(learnRoutes, { prefix: "/api" });
  await app.register(institutionsRoutes, { prefix: "/api" });
  await app.register(representativesRoutes, { prefix: "/api" });
  await app.register(bureaucracyRoutes, { prefix: "/api" });
  await app.register(simulatorRoutes, { prefix: "/api" });
  await app.register(citizenActionRoutes, { prefix: "/api" });
  await app.register(sourcesRoutes, { prefix: "/api" });
  await app.register(searchRoutes, { prefix: "/api" });
  await app.register(placesRoutes, { prefix: "/api" });
  await app.register(groupsRoutes, { prefix: "/api" });
  await app.register(assistantRoutes, { prefix: "/api" });
  await app.register(askRoutes, { prefix: "/api" });
  await app.register(mediaRoutes, { prefix: "/api" });
  await app.register(moderationRoutes, { prefix: "/api" });
  await app.register(reportsRoutes, { prefix: "/api" });
  await app.register(coverageRoutes, { prefix: "/api" });
  await app.register(adminRoutes, { prefix: "/api/admin" });
  await app.register(authRoutes, { prefix: "/api/auth" });
  await app.register(viewRoutes, { prefix: "/api" });

  return app;
}
