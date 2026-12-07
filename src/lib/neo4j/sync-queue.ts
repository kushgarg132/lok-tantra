import { Queue } from "bullmq";
import { redisConnection } from "@/lib/etl/queue";
import { createLogger } from "@/lib/observability/logger";
import { buildTenureEvent, type TenureFields } from "@/lib/neo4j/tenure-event";

export { buildTenureEvent };

export const NEO4J_SYNC_QUEUE = "neo4j-sync";
export const NEO4J_SYNC_DLQ = "neo4j-sync-dlq";

const log = createLogger("QUEUE:neo4j-sync");

export const neo4jSyncQueue = new Queue(NEO4J_SYNC_QUEUE, {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  connection: redisConnection as any,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 1000,
  },
});

// Inspection only: nothing consumes this queue, so dead events are never auto-retried.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const neo4jSyncDlq = new Queue(NEO4J_SYNC_DLQ, { connection: redisConnection as any });

/** Fire-and-forget: never awaited in a request path (Architecture §5.4). jobId left unset on purpose. */
export function publishTenureSync(action: "upsert", tenure: TenureFields): void;
export function publishTenureSync(action: "delete", tenure: { id: string }): void;
export function publishTenureSync(action: "upsert" | "delete", tenure: TenureFields | { id: string }): void {
  const event = action === "upsert" ? buildTenureEvent("upsert", tenure as TenureFields) : buildTenureEvent("delete", tenure);
  void neo4jSyncQueue.add("tenure", event).catch((e: Error) =>
    log.error("Failed to publish neo4j-sync event", { entityId: event.entityId, action, error: e.message }),
  );
}
