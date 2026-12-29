import "@/env";
import { Worker, Queue } from "bullmq";
import { redisConnection, sourceSyncQueue } from "../lib/etl/queue";
import { ingestEntityMedia, refreshStaleAssets } from "../lib/media/ingestion";
import type { IngestJobData } from "../lib/media/types";
import { createLogger } from "../lib/observability/logger";
import { withJobInstrumentation } from "../lib/observability/instrumentation";
import type { ScraperSource } from "../lib/observability/scraper-run";
import { prisma } from "../lib/db";
import { closeNeo4jDriver } from "../lib/neo4j/driver";
import { startNeo4jSyncWorker } from "./neo4j-sync";
import { neo4jSyncQueue, neo4jSyncDlq } from "../lib/neo4j/sync-queue";
import { ADAPTERS } from "../lib/updater/adapters";
import { deadLettered, registerSourceSchedules, startSourceSyncWorker } from "./source-sync";
import { startCoverageSnapshotWorker } from "./coverage-snapshot";
import { startStorePhotosWorker } from "./store-photos";

// No ADR_MYNETA: myneta.info is not contacted at all until ADR's permission is recorded (CV-NFR-13, Story 5.6).
const SOURCE_PROBE_URLS: Partial<Record<ScraperSource, string>> = {
  ECI_PORTAL:    "https://results.eci.gov.in",
  PRS_INDIA:     "https://prsindia.org",
  SUPREME_COURT: "https://sci.gov.in",
  INDIA_CODE_API:"https://api.indiacode.nic.in",
  WIKIDATA:      "https://query.wikidata.org",
  SANSAD:        "https://sansad.in",
};

// Dead-letter queue for jobs that have exhausted all retries
const dlqQueue = new Queue("dlq", { connection: redisConnection as any });

const log = createLogger("WORKER");
log.info("Starting LokTantra ETL Worker Process");

// ── 1. API Fetch Worker ──────────────────────────────────────────────────────
const apiFetchWorker = new Worker(
  "api-fetch",
  async (job) => {
    if (job.name === "manual-sync") {
      const source = job.data.source as ScraperSource;
      return withJobInstrumentation(
        async () => {
          const url = SOURCE_PROBE_URLS[source];
          if (url) {
            const res = await fetch(url, {
              method: "HEAD",
              signal: AbortSignal.timeout(10_000),
            });
            if (!res.ok) throw new Error(`Source returned HTTP ${res.status}`);
          }
          return { success: true };
        },
        { source, jobId: job.id },
      );
    }

    if (job.name === "dummy-job") {
      log.info("Executing dummy job", { payload: job.data }, { jobId: job.id });
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return { success: true, processed: job.data };
    }

    throw new Error(`Unknown api-fetch job: ${job.name}`);
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  { connection: redisConnection as any, concurrency: 5 },
);

// ── 2. Image Ingest Worker ───────────────────────────────────────────────────
const imageIngestWorker = new Worker(
  "image-ingest",
  async (job) => {
    if (job.name === "ingest-entity") {
      const data = job.data as IngestJobData;
      return withJobInstrumentation(
        async () => {
          const result = await ingestEntityMedia(data);
          if (!result.success) {
            log.warn(`No image found for ${data.entityType}:${data.entityId}`, { error: result.error }, { jobId: job.id });
          }
          return result;
        },
        { source: "IMAGE_INGEST", jobId: job.id },
      );
    }

    if (job.name === "refresh-stale") {
      const { olderThanDays = 30 } = job.data as { olderThanDays?: number };
      return withJobInstrumentation(
        () => refreshStaleAssets(olderThanDays),
        { source: "IMAGE_INGEST", jobId: job.id },
      );
    }

    throw new Error(`Unknown image-ingest job: ${job.name}`);
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  { connection: redisConnection as any, concurrency: 3 },
);

// ── 3. Neo4j Sync Worker (PG → Neo4j, own DLQ: neo4j-sync-dlq) ────────────────
const neo4jSyncWorker = startNeo4jSyncWorker();

// ── 4. Source Sync Worker (data updater, one job per adapter run, Story 5.2) ──
const sourceSyncWorker = startSourceSyncWorker();
registerSourceSchedules(sourceSyncQueue, ADAPTERS)
  .catch((e: Error) => log.error("Failed to register source-sync schedules", { error: e.message }))
  .finally(() => sourceSyncWorker.run().catch((e: Error) => log.error("source-sync worker stopped", { error: e.message })));

// ── 5. Coverage snapshot (daily, Story 13.1, D36) ─────────────────────────────
const coverageSnapshot = startCoverageSnapshotWorker();

// ── 6. Photos of people (daily, redesign phase 4a) ────────────────────────────
const storePhotosJob = startStorePhotosWorker();

// ── Structured event logging + DLQ routing for all workers ───────────────────
async function handleExhaustedJob(
  queueName: string,
  job: { id?: string; name?: string; attemptsMade?: number; data?: unknown } | undefined,
  err: Error,
  wlog: ReturnType<typeof createLogger>,
): Promise<void> {
  wlog.error("Job failed — all retries exhausted, routing to DLQ", {
    jobId:    job?.id,
    jobName:  job?.name,
    attempts: job?.attemptsMade,
    error:    err.message,
  });

  try {
    // Push a tombstone entry to the DLQ queue for inspection and manual replay
    await dlqQueue.add("dead-job", {
      originalQueue: queueName,
      jobId:         job?.id,
      jobName:       job?.name,
      jobData:       job?.data,
      errorMessage:  err.message,
      failedAt:      new Date().toISOString(),
    });

    // Persist a critical alert so the observability dashboard picks it up
    await prisma.alertEvent.create({
      data: {
        rule:     `dlq.${queueName}`,
        severity: "critical",
        message:  `Job ${job?.name ?? "unknown"} (id: ${job?.id}) exhausted all retries in queue "${queueName}": ${err.message}`,
        context:  { jobId: job?.id, jobName: job?.name, queue: queueName },
      },
    });
  } catch (alertErr) {
    wlog.error("Failed to write DLQ entry or alert", { error: (alertErr as Error).message });
  }
}

for (const [worker, name] of [
  [apiFetchWorker,    "api-fetch"   ],
  [imageIngestWorker, "image-ingest"],
  [sourceSyncWorker,  "source-sync" ],
  [coverageSnapshot.worker, "coverage-snapshot"],
  [storePhotosJob.worker, "store-photos"],
] as const) {
  const wlog = createLogger(`QUEUE:${name}`);
  worker.on("completed", (job) => wlog.info("Job completed", { jobId: job.id, jobName: job.name }));
  worker.on("stalled",   (jobId) => wlog.warn("Job stalled", { jobId }));
  worker.on("failed", (job, err) => {
    wlog.error("Job failed", { jobId: job?.id, jobName: job?.name, error: err.message });
    // Route to DLQ only when the job will not run again (retries exhausted or unrecoverable)
    if (deadLettered(job, err)) {
      handleExhaustedJob(name, job, err, wlog).catch(() => {});
    }
  });
}

// ── Graceful Shutdown ────────────────────────────────────────────────────────
// docker stop sends SIGTERM, Ctrl-C sends SIGINT.
async function shutdown() {
  log.info("Shutting down workers gracefully");
  await Promise.allSettled([
    apiFetchWorker.close(),
    imageIngestWorker.close(),
    sourceSyncWorker.close(),
    sourceSyncQueue.close(),
    coverageSnapshot.worker.close(),
    coverageSnapshot.queue.close(),
    storePhotosJob.worker.close(),
    storePhotosJob.queue.close(),
    neo4jSyncWorker.close(),
    neo4jSyncQueue.close(),
    neo4jSyncDlq.close(),
  ]);
  await closeNeo4jDriver();
  redisConnection.disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
