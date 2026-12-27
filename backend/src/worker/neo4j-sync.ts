import { Worker } from "bullmq";
import neo4j from "neo4j-driver";
import { redisConnection } from "@/lib/etl/queue";
import { prisma } from "@/lib/db";
import { getNeo4jDriver } from "@/lib/neo4j/driver";
import { NEO4J_SYNC_QUEUE, neo4jSyncQueue, neo4jSyncDlq } from "@/lib/neo4j/sync-queue";
import { applyTenureEvent, reconcileTenures, SYNCED_TENURE, TENURE_ROW_INCLUDE, type RunCypher } from "@/lib/neo4j/tenure-sync";
import { createLogger } from "@/lib/observability/logger";
import type { Neo4jSyncEvent } from "@/types/power-explorer";

export { applyTenureEvent };

const log = createLogger("QUEUE:neo4j-sync");

/** Daily full rebuild, catches events lost when Redis was down between the Postgres write and the publish. */
export const RECONCILE_JOB = "reconcile";
const RECONCILE_PATTERN = "30 3 * * *";

type FailedJob = { id?: string; attemptsMade?: number; opts?: { attempts?: number }; data?: unknown };

export function shouldMoveToDlq(job: FailedJob | undefined): boolean {
  return (job?.attemptsMade ?? 0) >= (job?.opts?.attempts ?? 3);
}

export async function moveToDlq(job: FailedJob | undefined, err: Error): Promise<void> {
  // Both writes are attempted even if one fails, so a dead event always leaves a trace somewhere.
  const [dlq, alert] = await Promise.allSettled([
    neo4jSyncDlq.add("dead-event", {
      originalJobId: job?.id,
      event: job?.data,
      errorMessage: err.message,
      failedAt: new Date().toISOString(),
    }),
    prisma.alertEvent.create({
      data: {
        rule: "dlq.neo4j-sync",
        severity: "critical",
        message: `neo4j-sync event (job ${job?.id}) exhausted all retries: ${err.message}`,
        context: { jobId: job?.id ?? null, queue: NEO4J_SYNC_QUEUE },
      },
    }),
  ]);
  const reason = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? (r.reason as Error).message : undefined);
  log.error("neo4j-sync event exhausted retries", {
    jobId: job?.id,
    error: err.message,
    dlqWritten: dlq.status === "fulfilled",
    alertWritten: alert.status === "fulfilled",
    dlqError: reason(dlq),
    alertError: reason(alert),
  });
}

const runOnNeo4j: RunCypher = async (cypher, params) => {
  const session = getNeo4jDriver().session({ defaultAccessMode: neo4j.session.WRITE });
  try {
    await session.executeWrite((tx) => tx.run(cypher, params));
  } finally {
    await session.close();
  }
};

const loadTenure = (id: string) => prisma.tenure.findFirst({ where: { id, ...SYNCED_TENURE }, include: TENURE_ROW_INCLUDE });

export function startNeo4jSyncWorker(): Worker {
  const worker = new Worker(
    NEO4J_SYNC_QUEUE,
    async (job) => {
      if (job.name === RECONCILE_JOB) {
        const rows = await prisma.tenure.findMany({ where: SYNCED_TENURE, include: TENURE_ROW_INCLUDE });
        await reconcileTenures(runOnNeo4j, rows);
        log.info("Reconciled tenure edges", { tenures: rows.length }, { jobId: job.id });
        return "reconciled";
      }
      const event = job.data as Neo4jSyncEvent;
      const result = await applyTenureEvent(runOnNeo4j, event, loadTenure);
      if (result === "skipped") {
        log.warn("Skipped neo4j-sync event: entity type not synced yet", { entityType: event.entityType, entityId: event.entityId }, { jobId: job.id });
      } else {
        log.info("Processed neo4j-sync event", { action: event.action, entityId: event.entityId }, { jobId: job.id });
      }
      return result;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { connection: redisConnection as any, concurrency: 1 },
  );

  worker.on("error", (err) => log.error("neo4j-sync worker error", { error: err.message }));
  worker.on("failed", (job, err) => {
    log.warn("neo4j-sync event failed", { jobId: job?.id, attemptsMade: job?.attemptsMade, error: err.message });
    if (shouldMoveToDlq(job)) {
      moveToDlq(job, err).catch((e: Error) => log.error("moveToDlq threw", { error: e.message }));
    }
  });

  neo4jSyncQueue
    .upsertJobScheduler("neo4j-reconcile", { pattern: RECONCILE_PATTERN }, { name: RECONCILE_JOB })
    .catch((e: Error) => log.error("Failed to schedule neo4j-sync reconcile", { error: e.message }));

  return worker;
}
