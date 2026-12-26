import { Queue, Worker } from "bullmq";
import { redisConnection } from "@/lib/etl/queue";
import { prisma } from "@/lib/db";
import { drawAuditSamples } from "@/lib/data/audit-sample";
import { saveCoverageSnapshot } from "@/lib/data/coverage";
import { purgeGapQuestions } from "@/lib/data/gap";
import { createLogger } from "@/lib/observability/logger";

// Story 13.1 (D36): one Coverage snapshot a day, read by GET /api/coverage and the /coverage page.

export const COVERAGE_SNAPSHOT_QUEUE = "coverage-snapshot";
export const SNAPSHOT_JOB = "snapshot";
/** 03:30 IST daily, after the overnight feeds (union-ministers 04:45 and later land in the next day's snapshot). */
export const SNAPSHOT_SCHEDULE = { pattern: "30 3 * * *", tz: "Asia/Kolkata" } as const;

const log = createLogger("QUEUE:coverage-snapshot");

export async function processCoverageSnapshot(now = new Date()) {
  // The one daily database job also drops old Ask question texts (Story 12.6); first, so a failed snapshot does not keep them.
  const purged = await purgeGapQuestions(now);
  if (purged) log.info("old Gap questions dropped", { purged });
  const r = await saveCoverageSnapshot(now);
  const figures = r.layers.map((l) => `${l.layer} ${l.covered}/${l.positions - l.vacant}`).join(", ");
  log.info("coverage snapshot written", { generatedAt: r.generatedAt, figures });
  // Monthly accuracy audit (Story 13.2): draws on the first run of a month, else does nothing. Daily, so that a worker
  // that was down on the 1st catches up; last, so that a failed draw does not keep the snapshot.
  const drawn = await drawAuditSamples(now);
  if (drawn.length) log.info("audit samples drawn", { figures: drawn.map((d) => `${d.layer} ${d.drawn}`).join(", ") });
  return { generatedAt: r.generatedAt };
}

/** Registers the daily schedule; the first start after deploy writes one at once, so the page is not empty for a day. */
export async function scheduleCoverageSnapshot(queue: Pick<Queue, "upsertJobScheduler" | "add">) {
  await queue.upsertJobScheduler("coverage-snapshot-daily", SNAPSHOT_SCHEDULE, { name: SNAPSHOT_JOB });
  if (!(await prisma.coverageSnapshot.findFirst({ select: { id: true } }))) await queue.add(SNAPSHOT_JOB, {});
}

export function startCoverageSnapshotWorker(): { worker: Worker; queue: Queue } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const connection = redisConnection as any;
  const queue = new Queue(COVERAGE_SNAPSHOT_QUEUE, { connection, defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: 30, removeOnFail: 100 } });
  const worker = new Worker(COVERAGE_SNAPSHOT_QUEUE, () => processCoverageSnapshot(), { connection, concurrency: 1 });
  worker.on("error", (err) => log.error("coverage-snapshot worker error", { error: err.message }));
  scheduleCoverageSnapshot(queue).catch((e: Error) => log.error("coverage snapshot not scheduled", { error: e.message }));
  return { worker, queue };
}
