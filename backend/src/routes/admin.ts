import { z } from "zod";
import Redis from "ioredis";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireRole } from "@/lib/auth/guard";
import { queryAuditLog, getAuditStats } from "@/lib/audit/service";
import { getScraperHealth } from "@/lib/observability/scraper-run";
import { getDataFreshness } from "@/lib/observability/freshness";
import { getCoverage } from "@/lib/data/coverage";
import { getGapReport } from "@/lib/data/gap";
import { evaluateAlerts, getRecentAlerts, ALERT_RULES } from "@/lib/observability/alert-engine";
import { getMultiCounters } from "@/lib/observability/metrics";
import type { QueueName } from "@/lib/observability/recovery";
import { adminQueuesRoutes } from "@/routes/admin-queues";
import { duplicateReport } from "@/lib/updater/merge";
import { adminUpdatesRoutes } from "@/routes/admin-updates";
import { adminImportsRoutes } from "@/routes/admin-imports";
import { adminSuppressionsRoutes } from "@/routes/admin-suppressions";
import { adminAuditSamplesRoutes } from "@/routes/admin-audit-samples";
import { adminElectionsRoutes } from "@/routes/admin-elections";
import { lenientJson } from "@/lib/http/lenient-json";

// lib/observability/recovery and lib/observability/diagnostics import lib/etl/queue, which opens
// Redis at import: they and lib/etl/queue are imported lazily inside the handlers.

const SOURCES = ["ADR_MYNETA", "ECI_PORTAL", "PRS_INDIA", "SUPREME_COURT", "INDIA_CODE_API", "IMAGE_INGEST", "WIKIDATA", "SANSAD", "CABSEC", "STATE_PORTAL", "UNION_BODIES", "HIGH_COURTS"] as const;
const COUNTER_KEYS = SOURCES.flatMap((s) => [
  `scraper.${s}.runs.success`,
  `scraper.${s}.runs.failed`,
]);
const SourceSchema = z.enum(SOURCES);

const VALID_QUEUES = new Set<QueueName>(["api-fetch", "source-sync", "image-ingest"]);

const RecoveryAction = z.enum(["requeue-all", "requeue", "drain"]);
const RecoveryBody = z.object({
  queue: z.string().max(50).optional().default(""),
  // Was `Number(limit) || 50` with no bound.
  limit: z.preprocess((v) => (v === undefined || v === null || v === "" || v === 0 ? undefined : v),
    z.coerce.number().int().min(1).max(500).default(50)),
});

const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

/** Registered with prefix "/api/admin"; every route here (Bull Board included) needs ADMIN. */
export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("onRequest", requireRole("ADMIN"));

  // Already paginated (limit + offset, returns total); limit capped at 100 like other lists.
  app.get("/audit", {
    schema: {
      querystring: z.object({
        view:     z.string().max(20).optional(),
        userId:   z.string().max(64).optional(),
        action:   z.string().max(100).optional(),
        resource: z.string().max(100).optional(),
        result:   z.enum(["success", "failure", "blocked"]).optional(),
        since:    z.coerce.date().optional(),
        until:    z.coerce.date().optional(),
        limit:    z.coerce.number().int().min(1).max(100).default(100),
        offset:   z.coerce.number().int().min(0).default(0),
      }),
    },
  }, async (req) => {
    const { view = "logs", since, ...q } = req.query;
    if (view === "stats") return getAuditStats(since);
    return queryAuditLog({ ...q, since });
  });

  // Bounded by Layers × Tiers × States, so not paginated (Story 8.9).
  app.get("/coverage", {
    schema: {
      querystring: z.object({
        institution: z.string().trim().min(1).max(100).optional(),
        seats:       z.enum(["true", "false"]).default("false"),
      }),
    },
  }, async (req, reply) => {
    const report = await getCoverage({ institution: req.query.institution, seatsOnly: req.query.seats === "true" });
    if (!report) return reply.code(404).send({ error: "Not found" });
    if (req.query.institution || req.query.seats === "true") return report;
    const { people, duplicates, rate } = await duplicateReport(); // the list is GET /admin/updates/duplicates (Story 10.6)
    return { ...report, duplicates: { people, duplicates, rate } };
  });

  // What Ask could not answer (Story 12.6): counts by Office and Layer; limit and offset page the latest questions.
  app.get("/gaps", {
    schema: { querystring: z.object({
      limit:  z.coerce.number().int().min(1).max(100).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    }) },
  }, async (req) => getGapReport(req.query.limit, req.query.offset));

  app.get("/observability", async () => {
    const { getQueueDepths } = await import("@/lib/observability/recovery");
    const [healthRes, freshnessRes, alertsRes, depthsRes, counters] = await Promise.allSettled([
      getScraperHealth(),
      getDataFreshness(),
      evaluateAlerts(),
      getQueueDepths(),
      getMultiCounters(COUNTER_KEYS),
    ]);

    return {
      ts:            Date.now(),
      scraperHealth: healthRes.status    === "fulfilled" ? healthRes.value    : [],
      freshness:     freshnessRes.status === "fulfilled" ? freshnessRes.value : [],
      alerts:        alertsRes.status    === "fulfilled" ? alertsRes.value    : [],
      queueDepths:   depthsRes.status    === "fulfilled" ? depthsRes.value    : {},
      counters:      counters.status     === "fulfilled" ? counters.value     : {},
    };
  });

  app.get("/observability/alerts", async () => {
    const [active, history] = await Promise.allSettled([evaluateAlerts(), getRecentAlerts(50)]);
    return {
      active:  active.status  === "fulfilled" ? active.value.filter((a) => a.fired) : [],
      history: history.status === "fulfilled" ? history.value : [],
      rules:   ALERT_RULES.map((r) => ({ id: r.id, name: r.name, severity: r.severity })),
    };
  });

  app.get("/observability/diagnostics", async (_req, reply) => {
    const { runDiagnostics } = await import("@/lib/observability/diagnostics");
    const result = await runDiagnostics();
    const httpStatus =
      result.overall === "healthy"  ? 200 :
      result.overall === "degraded" ? 207 :
      503;
    return reply.code(httpStatus).send(result);
  });

  app.get("/observability/logs", {
    schema: {
      querystring: z.object({
        limit:  z.coerce.number().int().min(1).max(500).default(100),
        level:  z.enum([...LOG_LEVELS, ""]).default(""),
        source: z.string().max(100).default(""),
      }),
    },
  }, async (req) => {
    const { limit, level, source } = req.query;

    // A fresh client per request, as before: the log stream must answer even while Redis is down.
    let r: Redis | null = null;
    try {
      r = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
        connectTimeout: 2000, maxRetriesPerRequest: 1,
      });
      // Without a listener ioredis logs "Unhandled error event" on every call while Redis is down.
      r.on("error", () => {});

      const raw = await r.lrange("obs:logs", 0, Math.min(limit * 4, 3000) - 1);

      const entries = raw
        .map((s) => { try { return JSON.parse(s); } catch { return null; } })
        .filter(Boolean)
        .filter((e: Record<string, string>) => !level  || e.level  === level)
        .filter((e: Record<string, string>) => !source || String(e.source).includes(source))
        .slice(0, limit);

      return { entries, total: entries.length };
    } catch {
      return { entries: [], total: 0, error: "Redis unavailable" };
    } finally {
      try { r?.disconnect(); } catch { /* already closed */ }
    }
  });

  // The body is read leniently (any content type, malformed = no action), so a missing,
  // empty or non-object body falls through to "Unknown action", as before.
  await app.register(async (scope) => {
    lenientJson(scope);
    scope.post("/observability/recovery", async (req, reply) => {
      const action = RecoveryAction.safeParse((req.body as { action?: unknown } | null)?.action);
      if (!action.success) {
        return reply.code(400).send({ error: "Unknown action. Use: requeue-all | requeue | drain" });
      }
      const parsed = RecoveryBody.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid request body", details: parsed.error.flatten() });
      }
      const { queue, limit } = parsed.data;
      if (action.data !== "requeue-all" && !VALID_QUEUES.has(queue as QueueName)) {
        return reply.code(400).send({ error: "Invalid queue name" });
      }

      // Loaded only for a valid request: it opens the BullMQ Redis connection at import.
      const { requeueFailed, requeueAllFailed, drainQueue } = await import("@/lib/observability/recovery");
      if (action.data === "requeue-all") return { results: await requeueAllFailed(limit) };
      if (action.data === "requeue") return { result: await requeueFailed(queue as QueueName, limit) };
      return { result: await drainQueue(queue as QueueName) };
    });
  });

  app.post("/scrapers/:source/run", {
    schema: { params: z.object({ source: z.string() }) },
  }, async (req, reply) => {
    const parsed = SourceSchema.safeParse(req.params.source);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid source", details: parsed.error.flatten() });
    }
    // CV-NFR-13 (Story 5.6): no probe of myneta.info until ADR's permission is recorded.
    if (parsed.data === "ADR_MYNETA") return reply.code(400).send({ error: "Source locked: ADR permission not recorded" });
    const { apiFetchQueue } = await import("@/lib/etl/queue");
    const job = await apiFetchQueue.add(
      "manual-sync",
      { source: parsed.data },
      { jobId: `manual-sync:${parsed.data}:${Date.now()}` },
    );
    return { jobId: job.id, source: parsed.data };
  });

  await app.register(adminQueuesRoutes, { prefix: "/queues" });
  await app.register(adminUpdatesRoutes, { prefix: "/updates" });
  await app.register(adminSuppressionsRoutes, { prefix: "/suppressions" });
  await app.register(adminImportsRoutes, { prefix: "/imports" });
  await app.register(adminElectionsRoutes, { prefix: "/elections" });
  await app.register(adminAuditSamplesRoutes, { prefix: "/audit-samples" });
};
