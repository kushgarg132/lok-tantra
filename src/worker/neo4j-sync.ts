import { Worker } from "bullmq";
import neo4j from "neo4j-driver";
import { redisConnection } from "@/lib/etl/queue";
import { prisma } from "@/lib/db";
import { getNeo4jDriver } from "@/lib/neo4j/driver";
import { NEO4J_SYNC_QUEUE, neo4jSyncDlq } from "@/lib/neo4j/sync-queue";
import { applyTenureEvent, type RunCypher } from "@/lib/neo4j/tenure-sync";
import { createLogger } from "@/lib/observability/logger";
import type { Neo4jSyncEvent } from "@/types/power-explorer";

export { applyTenureEvent };

const log = createLogger("QUEUE:neo4j-sync");

type FailedJob = { id?: string; attemptsMade?: number; opts?: { attempts?: number }; data?: unknown };

export function shouldMoveToDlq(job: FailedJob | undefined): boolean {
  return (job?.attemptsMade ?? 0) >= (job?.opts?.attempts ?? 3);
}

export async function moveToDlq(job: FailedJob | undefined, err: Error): Promise<void> {
  log.error("neo4j-sync event exhausted retries, moved to neo4j-sync-dlq", { jobId: job?.id, error: err.message });
  await neo4jSyncDlq.add("dead-event", {
    originalJobId: job?.id,
    event: job?.data,
    errorMessage: err.message,
    failedAt: new Date().toISOString(),
  });
  await prisma.alertEvent.create({
    data: {
      rule: "dlq.neo4j-sync",
      severity: "critical",
      message: `neo4j-sync event (job ${job?.id}) exhausted all retries: ${err.message}`,
      context: { jobId: job?.id ?? null, queue: NEO4J_SYNC_QUEUE },
    },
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

export function startNeo4jSyncWorker(): Worker {
  const worker = new Worker(
    NEO4J_SYNC_QUEUE,
    async (job) => {
      const event = job.data as Neo4jSyncEvent;
      const result = await applyTenureEvent(runOnNeo4j, event);
      if (result === "skipped") {
        log.warn("Skipped neo4j-sync event: entity type not synced yet", { entityType: event.entityType, entityId: event.entityId }, { jobId: job.id });
      } else {
        log.info("Processed neo4j-sync event", { action: event.action, entityId: event.entityId }, { jobId: job.id });
      }
      return result;
    },
    // Tenure changes are rare; one at a time keeps events for the same tenure in order.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { connection: redisConnection as any, concurrency: 1 },
  );

  worker.on("failed", (job, err) => {
    log.warn("neo4j-sync event failed", { jobId: job?.id, attemptsMade: job?.attemptsMade, error: err.message });
    if (shouldMoveToDlq(job)) {
      moveToDlq(job, err).catch((e: Error) => log.error("Failed to write neo4j-sync DLQ entry or alert", { error: e.message }));
    }
  });

  return worker;
}
