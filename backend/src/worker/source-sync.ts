import { UnrecoverableError, Worker, type Job, type Queue } from "bullmq";
import { redisConnection } from "@/lib/etl/queue";
import { prisma } from "@/lib/db";
import { withJobInstrumentation } from "@/lib/observability/instrumentation";
import { createLogger } from "@/lib/observability/logger";
import { ADAPTERS } from "@/lib/updater/adapters";
import { HELD_RULE, raiseReviewAlerts } from "@/lib/updater/review";
import { runAdapter, ZeroItemsError } from "@/lib/updater/run";
import { AdapterSchemaError } from "@/lib/updater/contract";
import type { SourceAdapter } from "@/lib/updater/types";

// Data updater queue (Story 5.2): one job = one adapter run (Architecture Decision 8).

export const SOURCE_SYNC_QUEUE = "source-sync";
export const SCHEDULER_PREFIX = "source-sync:";
/** Message prefix of a zero-items failure: already alerted, so it skips the dlq alert. */
export const ZERO_ITEMS = "zero-items:";

const log = createLogger("QUEUE:source-sync");

export interface SourceSyncDeps { adapters: readonly SourceAdapter[]; runAdapter: typeof runAdapter; raiseReviewAlerts?: typeof raiseReviewAlerts }

/** One open held-run alert per adapter (Story 5.3); review resolves it once the adapter has no held run left. */
async function alertHeld(adapterId: string, runId: string, heldReason: string | null) {
  try {
    const open = await prisma.alertEvent.findFirst({
      where: { rule: HELD_RULE, resolvedAt: null, context: { path: ["adapterId"], equals: adapterId } }, select: { id: true },
    });
    if (!open) await prisma.alertEvent.create({ data: {
      rule: HELD_RULE, severity: "warning", message: `${adapterId} run held: ${heldReason ?? "unknown reason"}. Review it in /admin/updates.`,
      context: { adapterId, runId },
    } });
  } catch (err) {
    log.error("held-run alert not written", { adapterId, error: (err as Error).message });
  }
}

export async function processSourceSync(
  job: Pick<Job, "id" | "data">,
  deps: SourceSyncDeps = { adapters: ADAPTERS, runAdapter },
) {
  const id = (job.data as { adapterId?: unknown } | undefined)?.adapterId;
  const adapter = deps.adapters.find((a) => a.id === id);
  if (!adapter) throw new UnrecoverableError(`unknown adapter: ${String(id)}`);

  try {
    return await processRun(job, adapter, deps);
  } finally {
    // Every run checks the queue for items older than 7 days; an alert error never fails the job.
    await (deps.raiseReviewAlerts ?? raiseReviewAlerts)().catch((err: Error) => log.error("review alert check failed", { error: err.message }));
  }
}

async function processRun(job: Pick<Job, "id" | "data">, adapter: SourceAdapter, deps: SourceSyncDeps) {
  try {
    return await withJobInstrumentation(
      async () => {
        const r = await deps.runAdapter(adapter);
        if (r.status === "held") await alertHeld(adapter.id, r.runId, r.heldReason);
        return { ...r, recordsProcessed: r.counts.proposals };
      },
      { source: adapter.scraperSource, jobId: job.id },
    );
  } catch (e) {
    if (e instanceof AdapterSchemaError) throw new UnrecoverableError(e.message); // deterministic: a retry parses the same output; dlq alerts
    if (!(e instanceof ZeroItemsError)) throw e; // retried by BullMQ, then dlq
    try {
      // One open alert per adapter: the next scheduled runs fail the same way until the adapter is fixed.
      const open = await prisma.alertEvent.findFirst({
        where: { rule: "updater.zero-items", resolvedAt: null, context: { path: ["adapterId"], equals: adapter.id } }, select: { id: true },
      });
      if (!open) await prisma.alertEvent.create({ data: {
        rule: "updater.zero-items", severity: "critical",
        message: `${e.message}: source layout changed? No data was changed.`,
        context: { adapterId: adapter.id, runId: e.runId, docs: e.docs, jobId: job.id ?? null },
      } });
    } catch (err) {
      log.error("zero-items alert not written", { adapterId: adapter.id, error: (err as Error).message });
      throw new UnrecoverableError(e.message); // no prefix: the dlq path raises the alert instead
    }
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
  const failed: { key: string; error: string }[] = [];
  const attempt = async (key: string, fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { failed.push({ key, error: (e as Error).message }); }
  };
  for (const a of adapters) {
    const key = `${SCHEDULER_PREFIX}${a.id}`;
    await attempt(key, () => queue.upsertJobScheduler(key, { pattern: a.cadence }, { name: "run", data: { adapterId: a.id } }));
  }
  const wanted = new Set(adapters.map((a) => `${SCHEDULER_PREFIX}${a.id}`));
  await attempt("list", async () => {
    for (const s of await queue.getJobSchedulers()) {
      if (s.key.startsWith(SCHEDULER_PREFIX) && !wanted.has(s.key)) await attempt(s.key, () => queue.removeJobScheduler(s.key));
    }
  });
  if (failed.length) {
    log.error("source-sync schedules not all registered", { failed });
    await prisma.alertEvent.create({ data: {
      rule: "updater.schedule", severity: "warning", message: `source-sync schedules failed: ${failed.map((f) => f.key).join(", ")}`, context: { failed },
    } }).catch((e: Error) => log.error("schedule alert not written", { error: e.message }));
  }
  log.info("source-sync schedules registered", { adapters: adapters.map((a) => a.id), failed: failed.length });
}

/** Not running until `worker.run()`: the caller reconciles schedules first, so no job of a removed adapter is picked up. */
export function startSourceSyncWorker(): Worker {
  // concurrency 1: two runs of one adapter must not overlap within this process (Story 5.1 deferral; one worker on the VM).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const worker = new Worker(SOURCE_SYNC_QUEUE, (job) => processSourceSync(job), { connection: redisConnection as any, concurrency: 1, autorun: false });
  worker.on("error", (err) => log.error("source-sync worker error", { error: err.message }));
  return worker;
}
