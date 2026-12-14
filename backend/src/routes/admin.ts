import { z } from "zod";
import Redis from "ioredis";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireRole } from "@/lib/auth/guard";
import { queryAuditLog, getAuditStats } from "@/lib/audit/service";
import { getScraperHealth } from "@/lib/observability/scraper-run";
import { getDataFreshness } from "@/lib/observability/freshness";
import { evaluateAlerts, getRecentAlerts, ALERT_RULES } from "@/lib/observability/alert-engine";
import { getMultiCounters } from "@/lib/observability/metrics";
import type { QueueName } from "@/lib/observability/recovery";
import { adminQueuesRoutes } from "@/routes/admin-queues";

// lib/observability/recovery and lib/observability/diagnostics import lib/etl/queue, which opens
// Redis at import: they and lib/etl/queue are imported lazily inside the handlers.

const SOURCES = ["ADR_MYNETA", "ECI_PORTAL", "PRS_INDIA", "SUPREME_COURT", "INDIA_CODE_API", "IMAGE_INGEST"] as const;
const COUNTER_KEYS = SOURCES.flatMap((s) => [
  `scraper.${s}.runs.success`,
  `scraper.${s}.runs.failed`,
]);
const SourceSchema = z.enum(SOURCES);

const VALID_QUEUES = new Set<QueueName>(["api-fetch", "scrape-html", "pdf-ocr", "image-ingest"]);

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

  // No body schema: a missing or non-object body falls through to "Unknown action", as before.
  app.post("/observability/recovery", async (req, reply) => {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const action = String(body.action ?? "");
    const queue  = String(body.queue  ?? "") as QueueName;
    const { requeueFailed, requeueAllFailed, drainQueue } = await import("@/lib/observability/recovery");

    if (action === "requeue-all") {
      return { results: await requeueAllFailed(Number(body.limit) || 50) };
    }

    if (action === "requeue") {
      if (!VALID_QUEUES.has(queue)) return reply.code(400).send({ error: "Invalid queue name" });
      return { result: await requeueFailed(queue, Number(body.limit) || 50) };
    }

    if (action === "drain") {
      if (!VALID_QUEUES.has(queue)) return reply.code(400).send({ error: "Invalid queue name" });
      return { result: await drainQueue(queue) };
    }

    return reply.code(400).send({ error: "Unknown action. Use: requeue-all | requeue | drain" });
  });

  app.post("/scrapers/:source/run", {
    schema: { params: z.object({ source: z.string() }) },
  }, async (req, reply) => {
    const parsed = SourceSchema.safeParse(req.params.source);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid source", details: parsed.error.flatten() });
    }
    const { apiFetchQueue } = await import("@/lib/etl/queue");
    const job = await apiFetchQueue.add(
      "manual-sync",
      { source: parsed.data },
      { jobId: `manual-sync:${parsed.data}:${Date.now()}` },
    );
    return { jobId: job.id, source: parsed.data };
  });

  await app.register(adminQueuesRoutes, { prefix: "/queues" });
};
