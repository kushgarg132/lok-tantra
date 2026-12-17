import { Queue, QueueOptions } from "bullmq";
import Redis from "ioredis";
import { registerCloser } from "@/lib/lifecycle/closers";

// Centralized Redis connection for BullMQ
export const redisConnection = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
  maxRetriesPerRequest: null, // Required by BullMQ
});

const defaultQueueOptions: QueueOptions = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  connection: redisConnection as any,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000, // Wait 5s, 25s, 125s on failures
    },
    removeOnComplete: 100, // Keep last 100 completed jobs
    removeOnFail: 1000,    // Keep last 1000 failed jobs for debugging
  },
};

// Admin source probes (`manual-sync`) and the `dummy-job` smoke test
export const apiFetchQueue = new Queue("api-fetch", defaultQueueOptions);

// Data updater: one job per adapter run (Story 5.2); 3 attempts, then the worker's dlq. "source" backoff = the worker's
// retryDelay (worker/source-sync.ts): what the source asked for in Retry-After, else the default exponential one.
export const sourceSyncQueue = new Queue("source-sync", {
  ...defaultQueueOptions,
  defaultJobOptions: { ...defaultQueueOptions.defaultJobOptions, backoff: { type: "source" } },
});

// Queue for media ingestion: image fetch, validate, process, and store
export const imageIngestQueue = new Queue("image-ingest", {
  ...defaultQueueOptions,
  defaultJobOptions: {
    ...defaultQueueOptions.defaultJobOptions,
    attempts: 2,               // Images fail for many reasons; 2 tries is enough
    backoff: { type: "exponential", delay: 10_000 },
    removeOnComplete: 200,
    removeOnFail: 500,
  },
});

/**
 * Utility to gracefully close all queues (used in worker shutdown)
 */
export async function closeQueues() {
  // allSettled: one failing close must not skip the others or the connection.
  await Promise.allSettled([apiFetchQueue, sourceSyncQueue, imageIngestQueue].map((q) => q.close()));
  redisConnection.disconnect();
}

// API shutdown closes these through runClosers(), only if a route loaded this module.
registerCloser(closeQueues);
