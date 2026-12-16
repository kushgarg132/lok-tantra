import { UnrecoverableError, Worker, type Job, type Queue } from "bullmq";
import { redisConnection } from "@/lib/etl/queue";
import { prisma } from "@/lib/db";
import { withJobInstrumentation } from "@/lib/observability/instrumentation";
import { createLogger } from "@/lib/observability/logger";
import { ADAPTERS } from "@/lib/updater/adapters";
import { runAdapter, ZeroItemsError } from "@/lib/updater/run";
import type { SourceAdapter } from "@/lib/updater/types";

// Data updater queue (Story 5.2): one job = one adapter run (Architecture Decision 8).

export const SOURCE_SYNC_QUEUE = "source-sync";
export const SCHEDULER_PREFIX = "source-sync:";
/** Message prefix of a zero-items failure: already alerted, so it skips the dlq alert. */
export const ZERO_ITEMS = "zero-items:";

const log = createLogger("QUEUE:source-sync");

export interface SourceSyncDeps { adapters: readonly SourceAdapter[]; runAdapter: typeof runAdapter }

export async function processSourceSync(
  job: Pick<Job, "id" | "data">,
  deps: SourceSyncDeps = { adapters: ADAPTERS, runAdapter },
) {
  const id = (job.data as { adapterId?: unknown } | undefined)?.adapterId;
  const adapter = deps.adapters.find((a) => a.id === id);
  if (!adapter) throw new UnrecoverableError(`unknown adapter: ${String(id)}`);

  try {
    return await withJobInstrumentation(
      async () => {
        const r = await deps.runAdapter(adapter);
        return { ...r, recordsProcessed: r.counts.proposals };
      },
      { source: adapter.scraperSource, jobId: job.id },
    );
  } catch (e) {
    if (!(e instanceof ZeroItemsError)) throw e; // retried by BullMQ, then dlq
    await prisma.alertEvent.create({ data: {
      rule: "updater.zero-items", severity: "critical",
      message: `${adapter.id} parsed zero items (previous run had ${e.previousItems}): source layout changed? No data was changed.`,
      context: { adapterId: adapter.id, previousItems: e.previousItems, jobId: job.id ?? null },
    } }).catch((err: Error) => log.error("zero-items alert not written", { adapterId: adapter.id, error: err.message }));
    throw new UnrecoverableError(`${ZERO_ITEMS} ${e.message}`); // a retry would parse the same page
  }
}

/** True when a failed job will not run again: retries used up, or unrecoverable (except zero-items, alerted above). */
export function deadLettered(job: { attemptsMade?: number; opts?: { attempts?: number } } | undefined, err: Error): boolean {
  if (err.name === "UnrecoverableError") return !err.message.startsWith(ZERO_ITEMS);
  return (job?.attemptsMade ?? 0) >= (job?.opts?.attempts ?? 3);
}

/** One job scheduler per adapter; schedulers of adapters no longer registered are removed. */
export async function registerSourceSchedules(
  queue: Pick<Queue, "upsertJobScheduler" | "getJobSchedulers" | "removeJobScheduler">,
  adapters: readonly SourceAdapter[],
): Promise<void> {
  for (const a of adapters) {
    await queue.upsertJobScheduler(`${SCHEDULER_PREFIX}${a.id}`, { pattern: a.schedule }, { name: "run", data: { adapterId: a.id } });
  }
  const wanted = new Set(adapters.map((a) => `${SCHEDULER_PREFIX}${a.id}`));
  for (const s of await queue.getJobSchedulers()) {
    if (s.key.startsWith(SCHEDULER_PREFIX) && !wanted.has(s.key)) await queue.removeJobScheduler(s.key);
  }
  log.info("source-sync schedules registered", { adapters: adapters.map((a) => a.id) });
}

export function startSourceSyncWorker(): Worker {
  // concurrency 1: two runs of one adapter must not overlap (Story 5.1 deferral).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const worker = new Worker(SOURCE_SYNC_QUEUE, (job) => processSourceSync(job), { connection: redisConnection as any, concurrency: 1 });
  worker.on("error", (err) => log.error("source-sync worker error", { error: err.message }));
  return worker;
}
